import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copySampleProject, engineMinor, errorText, GODOT_BIN, json, killAndWait, startServer } from './helpers.js';

describe.skipIf(!GODOT_BIN)('4.8 workflows and 4.7 compatibility', () => {
  let project: ReturnType<typeof copySampleProject>;
  let client: Awaited<ReturnType<typeof startServer>>;
  let modern: boolean;
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({name: 'godot_' + name, arguments: args});
  const file = (name: string) => path.join(project.dir, name);
  const scene = 'res://rig.tscn';
  beforeAll(async () => {
    modern = engineMinor() !== '4.7';
    project = copySampleProject();
    writeFileSync(file('rig.tscn'), '[gd_scene format=3]\n[node name="Rig" type="Skeleton3D"]\nbones/0/name = "Hip"\nbones/0/parent = -1\nbones/0/rest = Transform3D(1,0,0,0,1,0,0,0,1,0,0,0)\n');
    writeFileSync(file('tick.tres'), '[gd_resource type="AudioStreamWAV" format=3]\n[resource]\ndata = PackedByteArray(0, 1, 0)\n');
    writeFileSync(file('observer.gd'), `extends AnimationTree
func _ready():
	var blend = AnimationNodeBlendTree.new()
	blend.add_node("Shot", AnimationNodeOneShot.new())
	tree_root = blend
	active = false
	if ClassDB.class_exists("AnimationNodeObserverOneShot"):
		set("parameters/Shot/observer", ClassDB.instantiate("AnimationNodeObserverOneShot"))

func _process(_delta):
	if ClassDB.class_exists("AnimationNodeObserver"):
		get("parameters/Shot/observer").emit_signal("started")
`);
    writeFileSync(file('queries.tscn'), `[gd_scene format=3]
[ext_resource type="Script" path="res://observer.gd" id="1"]
[sub_resource type="CircleShape2D" id="circle"]
radius = 2.0
[sub_resource type="SphereShape3D" id="sphere"]
radius = 2.0
[node name="Queries" type="Node"]
[node name="Tree" type="AnimationTree" parent="."]
script = ExtResource("1")
[node name="Body2" type="RigidBody2D" parent="."]
freeze = true
[node name="Shape" type="CollisionShape2D" parent="Body2"]
shape = SubResource("circle")
[node name="Probe2" type="CollisionShape2D" parent="."]
position = Vector2(1,0)
shape = SubResource("circle")
[node name="Cast2" type="CollisionShape2D" parent="."]
position = Vector2(10,0)
shape = SubResource("circle")
[node name="Body3" type="RigidBody3D" parent="."]
freeze = true
[node name="Shape" type="CollisionShape3D" parent="Body3"]
shape = SubResource("sphere")
[node name="Probe3" type="CollisionShape3D" parent="."]
position = Vector3(1,0,0)
shape = SubResource("sphere")
[node name="Cast3" type="CollisionShape3D" parent="."]
position = Vector3(10,0,0)
shape = SubResource("sphere")
`);
    client = await startServer({ project: project.dir });
  }, 60000);
  afterAll(async () => {
    await client?.close();
    if (!project) return;
    const session = file('.godot/godot_mcp/session.json');
    if (existsSync(session)) await killAndWait(JSON.parse(readFileSync(session,'utf8')).pid);
    await project.cleanup();
  }, 30000);
  async function feature(name: string, args: Record<string, unknown>) {
    const raw = await call(name,args);
    if (modern) return json(raw);
    expect(errorText(raw)).toContain('UNSUPPORTED');
    return null;
  }

  it('inspects the active engine and scores the original candidates', async () => {
    const info = json(await call('project_features',{type:'Node'}));
    expect(info.classes.Trail3D).toBe(modern);
    expect(info.type.methods).toContain('get_child');
    expect(info.theme_sounds).toBe(modern);
    const hits = await feature('code_fuzzy',{query:'trail', targets:['Stone','Trail3D'],limit:1});
    if (modern) expect(hits.matches).toMatchObject([{index:1,target:'Trail3D'}]);
  },60000);
  it('persists a trail, bone modifier and skin scale in a scene', async () => {
    await feature('node_trail',{scene, name:'Dust', properties:{width:0.2,lifetime:2}});
    await feature('node_bone_adjuster',{scene,name:'Adjust'});
    await feature('node_skin_scale',{scene,path:'.',bone:'Hip',scale:[2,1,1]});
    const text = readFileSync(file('rig.tscn'),'utf8');
    if (modern) {
      expect(text).toContain('Trail3D');
      expect(text).toContain('BoneSpaceAdjuster3D');
      expect(text).toContain('skin_scale = Vector3(2, 1, 1)');
      await call('node_add',{scene,type:'Label',name:'Fit',properties:{resize_font_to_fit:true}}).then(json);
      expect(readFileSync(file('rig.tscn'),'utf8')).toContain('resize_font_to_fit = true');
    } else expect(text).not.toContain('Trail3D');
  },90000);
  it('validates streaming and writes XR and rendering settings', async () => {
    if (modern) expect(errorText(await call('project_rendering',{min_lod:5,max_lod:2}))).toContain('min_lod');
    await feature('project_rendering',{streaming:true,max_lod:4,memory_budget_mb:256,contact_shadows:true,multi_bounce:true});
    await feature('project_xr',{enabled:true,mode:'bounded',bounds:[1,2,3]});
    if (modern) {
      const state=json(await call('project_features'));
      expect(state.settings['rendering/textures/streaming/memory_budget_mb']).toBe(256);
      expect(state.settings['xr/openxr/extensions/spatial_container/enabled']).toBe(true);
    }
  },90000);
  it('builds and links a reusable subgraph and rejects bad wires before saving', async () => {
    const group = {path:'res://math.tres',name:'Double',inputs:[{name:'Source',type:'float'}],outputs:[{name:'Result',type:'float'}],
      nodes:[{id:2,type:'FloatOp',properties:{operator:'Add'}}],connections:[[0,0,2,0],[0,0,2,1],[2,0,1,0]]};
    if (modern) {
      expect(errorText(await call('visual_shader_group',{...group,connections:[[0,0,9,0]]}))).toContain('BAD_PARAMS');
      expect(existsSync(file('math.tres'))).toBe(false);
    }
    if (modern) {
      expect(errorText(await call('visual_shader_group',{...group,path:'res://../outside.tres'}))).toContain('BAD_PARAMS');
      expect(errorText(await call('visual_shader_group',{...group,nodes:[{id:2,type:'FloatOp',properties:{resource_path:'res://other.tres'}}]}))).toContain('BAD_PARAMS');
    }
    const made = await feature('visual_shader_group',group);
    if (!modern) return;
    expect(made.connections).toHaveLength(3);
    expect(errorText(await call('visual_shader_group',group))).toContain('CONFLICT');
    const shader='res://group_shader.tres';
    json(await call('visual_shader_graph',{path:shader,create:true,mode:'spatial',ops:[
      {op:'add_node',type:'Group',properties:{group:group.path}},
      {op:'connect',from:2,to:0,to_port:'roughness'}]}));
    expect(json(await call('visual_shader_check',{path:shader})).valid).toBe(true);
  },90000);
  it('writes and reads a Theme AudioStream',async()=>{
    const theme='res://sounds.tres';
    await feature('audio_theme_sound',{path:theme,control:'Button',event:'pressed_sound',sound:'res://tick.tres',create:true});
    if (modern) {
      expect(readFileSync(file('sounds.tres'),'utf8')).toContain('Button/sounds/pressed_sound');
      expect(JSON.stringify(json(await call('resource_read',{path:theme})))).toContain('tick.tres');
    }
  },60000);
  it('creates an Android AAR preset with Gradle', async()=>{
    await feature('export_android',{name:'Embedded',format:'aar',minification:true});
    if (modern) {
      const text=readFileSync(file('export_presets.cfg'),'utf8');
      expect(text).toContain('gradle_build/export_format=2');
      expect(text).toContain('gradle_build/use_gradle_build=true');
    }
  },60000);
  it('round trips Makima interpolation',async()=>{
    const anim='res://anim/anim_demo.tscn';
    await feature('anim_edit',{scene:anim,ops:[{op:'create',animation:'curve'},{op:'add_track',animation:'curve',path:'Sprite2D:scale',interpolation:'makima'}]});
    if (modern) expect(json(await call('anim_read',{scene:anim,animation:'curve'})).animation.tracks[0].interpolation).toBe('makima');
  },60000);
  it('imports streamed textures only on supported engines',async()=>{
    const res=await call('import_set',{path:'res://icon.svg',importer:'streamed_texture_2d'});
    if (modern) {
      json(res);
      expect(json(await call('import_get',{path:'res://icon.svg'}))).toMatchObject({importer:'streamed_texture_2d',imported:true});
    } else expect(errorText(res)).toContain('BAD_PARAMS');
  },90000);
  it('queries a real process and rejects missing hardware',async()=>{
    const run=json(await call('run_start',{mode:'process',headless:true,scene:'res://main.tscn'}));
    const run_id=run.run_id;
    try {
      const state=await feature('game_devices',{run_id});
      if (modern) {
        expect((await feature('game_device_set',{run_id,action:'budget_mb',value:256})).budget_mb_override).toBe(256);
        expect(state.orientation).toHaveLength(4);
        const set = (action: string, value: unknown) => feature('game_device_set',{run_id,action,value});
        expect((await set('pseudolocalization',true)).enabled).toBe(true);
        expect((await set('min_lod',1)).min_lod_override).toBe(1);
        expect((await set('max_lod',3)).max_lod_override).toBe(3);
        expect((await set('flush',true)).requested).toBe(true);
        await set('orientation',[0,0,0,1]);
        expect((await feature('game_devices',{run_id})).orientation).toEqual([0,0,0,1]);
        expect(errorText(await call('game_display',{run_id,action:'ime',rect:[0,0,1,1]}))).toContain('UNSUPPORTED');
        expect(errorText(await call('game_device_set',{run_id,action:'gyro',device:4095,value:true}))).toContain('BAD_PARAMS');
        if(!state.spatial_container_active) expect(errorText(await call('game_device_set',{run_id,action:'xr_visible',value:true}))).toContain('UNSUPPORTED');
      }
      const result=await feature('game_input',{run_id,steps:[{type:'touch',at:[10,10],long_press:true}]});
      if(modern) expect(result.steps[0].long_press).toBe(true);
    } finally { await call('run_stop',{run_id}); }
  },90000);
  it('queries physics in both dimensions and waits for an animation observer', async () => {
    const run_id = json(await call('run_start', {mode:'process',headless:true,scene:'res://queries.tscn'})).run_id;
    try {
      const observed = await feature('game_time', {run_id,action:'wait_for',node:'Tree',observer:'Shot',signal:'started',timeout_ms:3000});
      if (modern) expect(observed.observer).toBe('parameters/Shot/observer');
      for (const dim of [2,3]) {
        const origin = Array(dim).fill(0);
        const node = 'Body' + dim;
        const query = (action: string, params = {}) => feature('game_physics',{run_id,node,action,...params});
        const target = [...origin];
        target[0] = 10;
        const ray = await query('intersect_ray', {at:target, to:origin});
        if (!modern) continue;
        expect(ray.hit).toBe(true);
        expect(ray.results[0].point).toBeDefined();
        expect((await query('intersect_point', {at:origin})).results.length).toBeGreaterThan(0);
        for (const action of ['velocity','local_velocity']) expect((await query(action,{at:origin})).velocity).toBeDefined();
        for (const action of ['intersect_shape','collide_shape','get_rest_info']) {
          const overlap = await query(action,{node:'Probe'+dim});
          expect(overlap.results.length, action).toBeGreaterThan(0);
        }
        const motion = [...origin];
        motion[0] = -10;
        const cast = await query('cast_motion',{node:'Cast'+dim,motion});
        expect(cast.results[0].safe).toBeLessThan(1);
      }
    } finally { await call('run_stop',{run_id}); }
  },90000);
  it('uses editor docks when connected',async()=>{
    json(await call('editor_launch',{headless:true,wait_seconds:90}));
    const r=await feature('editor_workspace',{action:'dock',value:'2D'});
    if(modern) {
      expect(r.backend).toBe('editor');
      await feature('editor_workspace',{action:'clipboard',value:42});
      await feature('editor_workspace',{action:'paint',value:'res://main.tscn'});
    }
  },150000);
});
