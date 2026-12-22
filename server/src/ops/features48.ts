/** Godot 4.8 authoring. Feature checks run on the backend doing the edit. */
import { z } from 'zod';
import { OpError } from '../errors.js';
import { runtimeCall } from '../game/hub.js';
import { resolveProjectPathStrict } from '../project/paths.js';
import { forwardOp } from './backend.js';
import { defineOp, type Operation } from './types.js';

const props = z.record(z.string(), z.unknown());
const path = z.string().min(1);
const scene = path.optional();
const node = { scene, parent: path.default('.'), name: path.optional(), properties: props.optional() };
const run_id = z.string().optional();
const id = z.number().int().min(0).max(4095);
const port = z.number().int().min(0).max(63);
const ports = z.array(z.object({ name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/), type: z.enum(['float','int','uint','vec2','vec3','vec4','bool','transform']) })).max(32);
const vector = z.array(z.number()).min(2).max(3).optional();
const bool = z.boolean().optional();
const lod = z.number().int().min(0).max(13).optional();

export const operations = [
  defineOp({
    name: 'project.features', group: 'project', title: 'Inspect engine features', readOnly: true,
    description: 'Godot engine capabilities, 4.8 project settings and Android SDK readiness. Optional class inspection.',
    input: z.object({ type: path.optional() }),
    run: (args, ctx) => forwardOp(ctx, 'project.features', args),
  }),
  defineOp({
    name: 'code.fuzzy', group: 'code', title: 'Fuzzy search', readOnly: true,
    description: 'Godot 4.8 FuzzySearch ranks candidate strings by relevance.',
    input: z.object({ query: path.max(128), targets: z.array(path.max(256)).min(1).max(500), limit: z.number().int().min(1).max(100).default(20), case_sensitive: bool }),
    run: (args, ctx) => forwardOp(ctx, 'code.fuzzy', args),
  }),
  ...(['trail', 'bone_adjuster'] as const).map((kind) => defineOp({
    name: 'node.' + kind, group: 'node', title: kind === 'trail' ? 'Add Trail3D' : 'Add BoneSpaceAdjuster3D',
    readOnly: false,
    description: kind === 'trail' ? 'Godot 4.8 Trail3D. Set width, color, lifetime or max_length in properties.' : 'Godot 4.8 BoneSpaceAdjuster3D. Parent under a Skeleton3D.',
    input: z.object(node),
    run: (args, ctx) => forwardOp(ctx, 'node.' + kind, args, { needsScene: true }),
  })),
  defineOp({
    name: 'node.skin_scale', group: 'node', title: 'Set bone skin scale', readOnly: false,
    description: 'Godot 4.8 Skeleton3D bone skin scale by bone name.',
    input: z.object({ scene, path, bone: path, scale: z.tuple([z.number(), z.number(), z.number()]) }),
    run: (args, ctx) => forwardOp(ctx, 'node.skin_scale', args, { needsScene: true }),
  }),
  defineOp({
    name: 'project.rendering', group: 'project', title: 'Rendering settings', readOnly: false,
    description: 'Godot 4.8 texture streaming, contact shadows and multi-bounce occlusion. Restart to apply.',
    input: z.object({ streaming: bool, min_lod: lod, max_lod: lod, memory_budget_mb: z.number().int().min(1).max(65536).optional(), contact_shadows: bool, multi_bounce: bool }),
    run: (args, ctx) => forwardOp(ctx, 'project.rendering', args),
  }),
  defineOp({
    name: 'project.xr', group: 'project', title: 'Spatial container', readOnly: false,
    description: 'Godot 4.8 OpenXR spatial container setup. Requires a compatible runtime.',
    input: z.object({ enabled: z.boolean(), mode: z.enum(['bounded','immersive']).optional(), bounds: z.array(z.number().positive()).length(3).optional() }),
    run: (args, ctx) => forwardOp(ctx, 'project.xr', args),
  }),
  defineOp({
    name: 'audio.theme_sound', group: 'audio', title: 'Set theme sound', readOnly: false,
    description: 'Godot 4.8 assign a project AudioStream to a Theme control event. Set create for a new theme.',
    input: z.object({ path, control: path, event: path, sound: path, create: bool }),
    async run(args, ctx) {
      if ([args.control,args.event].some(v => v.includes('/'))) throw new OpError('BAD_PARAMS','Use single item names.');
      for (const p of [args.path,args.sound]) await checkPath(ctx.config.projectPath, p);
      return forwardOp(ctx, 'audio.theme_sound', args);
    },
  }),
  defineOp({
    name: 'visual.shader_group', group: 'visual', title: 'Create shader subgraph', readOnly: false,
    description: 'Godot 4.8 create a VisualShaderGroup .tres. Input ID 0, output 1. Wire [from,port,to,port]. Use Group in shader_graph.',
    input: z.object({ path, name: path.max(80), inputs: ports, outputs: ports.min(1),
      nodes: z.array(z.object({ id: id.min(2), type: path, properties: props.optional() })).max(128).default([]),
      connections: z.array(z.tuple([id,port,id,port])).max(512) }),
    async run(args, ctx) {
      await checkPath(ctx.config.projectPath, args.path);
      return forwardOp(ctx, 'visual.shader_group', args);
    },
  }),
  defineOp({
    name: 'editor.workspace', group: 'editor', title: 'Editor workspace', readOnly: false,
    description: 'Godot 4.8 focus a named editor dock, select a Node2D scene paint sample or set a primitive property clipboard value.',
    input: z.object({ action: z.enum(['dock','paint','clipboard']), value: z.union([path,z.number(),z.boolean()]) }),
    async run(args, ctx) {
      if (args.action !== 'clipboard' && typeof args.value !== 'string') throw new OpError('BAD_PARAMS', 'Expected a dock name or scene path.');
      if (args.action === 'paint') await checkPath(ctx.config.projectPath, String(args.value));
      return forwardOp(ctx, 'editor.workspace', args, { editorOnly: true });
    },
  }),
  defineOp({
    name: 'export.android', group: 'export', title: 'Android Gradle preset', readOnly: false,
    description: 'Godot 4.8 create Android APK/AAB/AAR preset. Gradle managed by Godot. SDK Manager installation is manual.',
    input: z.object({ name: path, format: z.enum(['apk','aab','aar']), minification: bool }),
    run: (args, ctx) => forwardOp(ctx, 'export.android', args),
  }),
  defineOp({
    name: 'game.physics', group: 'game', title: 'Query physics', readOnly: true,
    description: 'Godot 4.8 2D/3D space queries. Use CollisionShape for shapes, RigidBody for velocity.',
    input: z.object({ run_id, node: path, action: z.enum(['intersect_ray','intersect_point','intersect_shape','cast_motion','collide_shape','get_rest_info','velocity','local_velocity']),
      at: vector, to: vector, motion: vector, areas: bool, mask: z.number().int().min(0).max(4294967295).optional() }),
    run: ({run_id,...args}, ctx) => runtimeCall(ctx, run_id, 'physics.query', args, 10000),
  }),
  defineOp({
    name: 'game.display', group: 'game', title: 'Game window', readOnly: false,
    description: 'Godot 4.8 IME rectangle or Windows desktop toast.',
    input: z.object({ run_id, action: z.enum(['ime','toast','hide']), rect: z.array(z.number().int().min(-65536).max(65536)).length(4).optional(),
      title: path.max(128).optional(), text: path.max(512).optional(), id: z.number().int().optional() }),
    run: ({run_id,...args}, ctx) => runtimeCall(ctx, run_id, 'display.request', args, 10000),
  }),
  defineOp({
    name: 'game.devices', group: 'game', title: 'Device and streaming state', readOnly: true,
    description: 'Godot 4.8 game orientation, joypad touchpads, XR spatial container and texture memory.',
    input: z.object({ run_id }),
    run: ({run_id}, ctx) => runtimeCall(ctx, run_id, 'devices.state', {}, 10000),
  }),
  defineOp({
    name: 'game.device_set', group: 'game', title: 'Game device controls', readOnly: false,
    description: 'Godot 4.8 live texture controls, gyro, orientation, pseudolocalization or XR.',
    input: z.object({ run_id, action: z.enum(['budget_mb','gyro','xr_visible','xr_mode','pseudolocalization','orientation','min_lod','max_lod','flush']), device: id.optional(), value: z.union([z.array(z.number()).length(4),z.number().int().min(0).max(65536),z.boolean(),z.enum(['bounded','immersive'])]) }),
    run: ({run_id,...args}, ctx) => runtimeCall(ctx, run_id, 'devices.set', args, 10000),
  }),
] as Operation[];

async function checkPath(root: string, file: string) {
  try { await resolveProjectPathStrict(root, file); }
  catch (err) { throw new OpError('BAD_PARAMS', (err as Error).message); }
}
