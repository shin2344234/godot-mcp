@tool
extends RefCounted
## Godot 4.8 APIs are looked up dynamically so the same addon loads on 4.7.
const R := preload("../core/mcp_result.gd")
const RU := preload("../core/resource_util.gd")
const Codec := preload("../core/variant_codec.gd")
const Paths := preload("../core/node_paths.gd")
const ChangeSet := preload("../core/change_set.gd")
const SceneOps := preload("../core/scene_ops.gd")
const Project := preload("project_ops.gd")
const Resources := preload("resource_ops.gd")
const Exports := preload("export_ops.gd")
const Visual := preload("visual_ops.gd")
const STREAM := "rendering/textures/streaming/"
const XR := "xr/openxr/extensions/spatial_container/"
const RENDER := {
	"streaming": STREAM + "enabled", "min_lod": STREAM + "min_lod",
	"max_lod": STREAM + "max_lod", "memory_budget_mb": STREAM + "memory_budget_mb",
	"contact_shadows": "rendering/lights_and_shadows/contact_shadow/enabled",
	"multi_bounce": "rendering/lights_and_shadows/multi_bounce_occlusion/enabled",
}


static func methods() -> Dictionary:
	return {
		"project.features": {"kind": "project", "fn": features},
		"code.fuzzy": {"kind": "project", "fn": fuzzy},
		"node.trail": {"kind": "scene_mutation", "fn": trail},
		"node.bone_adjuster": {"kind": "scene_mutation", "fn": adjuster},
		"node.skin_scale": {"kind": "scene_mutation", "fn": skin_scale},
		"project.rendering": {"kind": "project", "fn": rendering},
		"project.xr": {"kind": "project", "fn": xr},
		"audio.theme_sound": {"kind": "project", "fn": sound},
		"visual.shader_group": {"kind": "project", "fn": shader_group},
		"editor.workspace": {"kind": "project", "fn": workspace, "editor_only": true},
		"export.android": {"kind": "project", "fn": android},
	}


static func unsupported() -> Dictionary:
	return R.err(R.UNSUPPORTED, "This feature requires Godot 4.8 or later. Check project.features and the active editor version.")


static func features(p: Dictionary, env: Dictionary) -> Dictionary:
	var classes := {}
	for cls: String in ["Trail3D", "BoneSpaceAdjuster3D", "VisualShaderGroup", "FuzzySearch", "TextureStreaming", "OpenXRSpatialContainerExtension", "AnimationNodeObserver", "ScenePaint2DEditor"]:
		classes[cls] = ClassDB.class_exists(cls)
	var settings := {}
	for key: String in RENDER.values() + [XR + "enabled", XR + "bounds_mode", XR + "bounds"]:
		if ProjectSettings.has_setting(key):
			settings[key] = Codec.encode(ProjectSettings.get_setting(key))
	var sdk := {}
	for key: String in ["android_sdk_path", "java_sdk_path"]:
		var folder := OS.get_environment("ANDROID_HOME" if key == "android_sdk_path" else "JAVA_HOME")
		if env.get("editor", false):
			var es: Object = env["interface"].call("get_editor_settings")
			if es.has_setting("export/android/" + key):
				folder = str(es.get_setting("export/android/" + key))
		sdk[key] = not folder.is_empty() and DirAccess.dir_exists_absolute(folder)
	var out := {"version": Engine.get_version_info().string, "classes": classes, "settings": settings,
		"android_directories": sdk, "sdk_source": "editor" if env.get("editor", false) else "environment",
		"theme_sounds": ClassDB.class_has_method("Theme", "set_sound")}
	if p.has("type"):
		var cls: String = p.type
		if not ClassDB.class_exists(cls):
			return R.err(R.NOT_FOUND, "Class '%s' is unavailable on this engine." % cls)
		var props: Array[String] = []
		for prop: Dictionary in ClassDB.class_get_property_list(cls, true):
			if prop.usage & PROPERTY_USAGE_STORAGE:
				props.append(prop.name)
		var methods_here := []
		for m: Dictionary in ClassDB.class_get_method_list(cls, true):
			if not str(m.name).begins_with("_"):
				methods_here.append(m.name)
		var signals_here := []
		for sig: Dictionary in ClassDB.class_get_signal_list(cls, true):
			signals_here.append(sig.name)
		out["type"] = {"name": cls, "base": ClassDB.get_parent_class(cls), "properties": props,
			"methods": methods_here, "signals": signals_here}
	return R.ok(out)


static func fuzzy(p: Dictionary, _env: Dictionary) -> Dictionary:
	if not ClassDB.class_exists("FuzzySearch"):
		return unsupported()
	var search: Object = ClassDB.instantiate("FuzzySearch")
	search.set("max_results", int(p.get("limit", 20)))
	search.set("case_sensitive", bool(p.get("case_sensitive", false)))
	var matches := []
	for hit: Object in search.call("search_all", p.query, PackedStringArray(p.targets)):
		matches.append({"target": hit.get("target"), "score": hit.get("score"), "index": hit.get("original_index")})
	return R.ok({"matches": matches})


static func trail(root: Node, p: Dictionary) -> Dictionary:
	if not ClassDB.class_exists("Trail3D"):
		return unsupported()
	return SceneOps.plan_node_add(root, p.merged({"type": "Trail3D"}, true))


static func adjuster(root: Node, p: Dictionary) -> Dictionary:
	if not ClassDB.class_exists("BoneSpaceAdjuster3D"):
		return unsupported()
	var parent := Paths.resolve(root, p.get("parent", "."), "parent")
	if R.is_err(parent):
		return parent
	if not parent.value is Skeleton3D:
		return R.err(R.BAD_PARAMS, "BoneSpaceAdjuster3D requires a Skeleton3D parent.")
	return SceneOps.plan_node_add(root, p.merged({"type": "BoneSpaceAdjuster3D"}, true))


static func skin_scale(root: Node, p: Dictionary) -> Dictionary:
	if not ClassDB.class_has_method("Skeleton3D", "set_bone_skin_scale"):
		return unsupported()
	var found := Paths.resolve(root, p.path, "path")
	if R.is_err(found):
		return found
	var sk := found.value as Skeleton3D
	if sk == null:
		return R.err(R.BAD_PARAMS, "Expected a Skeleton3D.")
	var err := Paths.check_editable(root, sk, "edit bone skin scale")
	if not err.is_empty():
		return err
	var idx := sk.find_bone(p.bone)
	if idx < 0:
		return R.err(R.NOT_FOUND, "No bone named '%s'." % p.bone)
	var cs := ChangeSet.new()
	cs.do_method(sk, &"set_bone_skin_scale", [idx, Vector3(p.scale[0], p.scale[1], p.scale[2])])
	cs.undo_method(sk, &"set_bone_skin_scale", [idx, sk.call("get_bone_skin_scale", idx)])
	var finish := func() -> Dictionary:
		return {"bone": p.bone, "scale": Codec.encode(sk.call("get_bone_skin_scale", idx))}
	return {"changes": cs, "finish": finish}


static func rendering(p: Dictionary, env: Dictionary) -> Dictionary:
	if Engine.get_version_info().hex < 0x040800:
		return unsupported()
	var settings := {}
	for k: String in RENDER:
		if p.has(k):
			settings[RENDER[k]] = p[k]
	if p.has("memory_budget_mb"):
		settings[STREAM + "memory_budget_enabled"] = true
	if p.get("min_lod", ProjectSettings.get_setting(STREAM + "min_lod")) > p.get("max_lod", ProjectSettings.get_setting(STREAM + "max_lod")):
		return R.err(R.BAD_PARAMS, "min_lod exceeds max_lod.")
	return Project.set_settings({"settings": settings}, env)


static func xr(p: Dictionary, env: Dictionary) -> Dictionary:
	if not ProjectSettings.has_setting(XR + "enabled"):
		return unsupported()
	var settings := {}
	settings[XR + "enabled"] = p.enabled
	if p.has("mode"):
		settings[XR + "bounds_mode"] = 1 if p.mode == "immersive" else 0
	if p.has("bounds"):
		settings[XR + "bounds"] = p.bounds
	return Project.set_settings({"settings": settings}, env)


static func android(p: Dictionary, env: Dictionary) -> Dictionary:
	if Engine.get_version_info().hex < 0x040800:
		return unsupported()
	var options := {"gradle_build/use_gradle_build": true, "gradle_build/export_format": ["apk", "aab", "aar"].find(p.format),
		"gradle_build/minification": p.get("minification", false)}
	return Exports.set_preset({"create": {"platform": "Android", "name": p.name}, "set": options}, env)


static func sound(p: Dictionary, env: Dictionary) -> Dictionary:
	if not ClassDB.class_has_method("Theme", "set_sound"):
		return unsupported()
	var args := {"path": p.path, "properties": {"%s/sounds/%s" % [p.control, p.event]: p.sound}}
	if p.get("create", false):
		args["type"] = "Theme"
		return Resources.create(args, env)
	var loc := RU.resolve(p.path)
	if R.is_err(loc):
		return loc
	var loaded := RU.load_existing(loc.value, "audio.theme_sound")
	if R.is_err(loaded):
		return loaded
	if not loaded.value is Theme:
		return R.err(R.BAD_PARAMS, "Expected an existing Theme resource.")
	return Resources.set_properties(args, env)


static func workspace(p: Dictionary, env: Dictionary) -> Dictionary:
	var ei: Object = env["interface"]
	if Engine.get_version_info().hex < 0x040800:
		return unsupported()
	match p.action:
		"dock":
			var dock: Object = ei.call("get_dock_by_name", str(p.value))
			if dock == null:
				return R.err(R.NOT_FOUND, "Unknown editor dock.")
			dock.call("make_visible")
		"clipboard":
			ei.call("get_inspector").call("set_property_clipboard", p.value)
		"paint":
			var loc := RU.resolve(str(p.value))
			if R.is_err(loc):
				return loc
			var loaded := RU.load_existing(loc.value, "editor.workspace")
			if R.is_err(loaded):
				return loaded
			if not loaded.value is PackedScene:
				return R.err(R.BAD_PARAMS, "Select a PackedScene with a Node2D root.")
			var sample: Node = loaded.value.instantiate()
			if not sample is Node2D:
				if sample != null:
					sample.free()
				return R.err(R.BAD_PARAMS, "Scene painter requires a Node2D root.")
			ei.call("get_scene_paint_2d").call("set_painted_scene", sample)
		_:
			return R.err(R.BAD_PARAMS, "Unknown workspace action.")
	return R.ok({"action": p.action, "value": p.value})


const PORT_TYPES := ["float", "int", "uint", "vec2", "vec3", "vec4", "bool", "transform"]


## Assemble a new subgraph in memory. Never replace an existing resource.
static func shader_group(p: Dictionary, env: Dictionary) -> Dictionary:
	if not ClassDB.class_exists("VisualShaderGroup"):
		return unsupported()
	var loc := RU.resolve(p.path)
	if R.is_err(loc):
		return loc
	var path: String = loc.value
	if path.get_extension() != "tres":
		return R.err(R.BAD_PARAMS, "Use a .tres file for the shader group.")
	if FileAccess.file_exists(path):
		return R.err(R.CONFLICT, "Shader group target already exists.")
	var group: Resource = ClassDB.instantiate("VisualShaderGroup")
	group.set("group_name", p.name)
	for direction: String in ["input", "output"]:
		var ports: Array = p[direction + "s"]
		var seen := {}
		for i: int in ports.size():
			var spec: Dictionary = ports[i]
			var kind := PORT_TYPES.find(spec.type)
			if kind < 0 or seen.has(spec.name):
				return R.err(R.BAD_PARAMS, "Invalid or duplicate group port.")
			seen[spec.name] = true
			group.call("insert_" + direction + "_port", i, kind, spec.name)
	# Use Godot's deserialization setter to link both interface nodes to their group.
	group.set("nodes/0/node", ClassDB.instantiate("VisualShaderNodeGroupInput"))
	group.set("nodes/1/node", ClassDB.instantiate("VisualShaderNodeGroupOutput"))
	group.call("set_node_position", 1, Vector2(650, 0))
	var ids := {0: true, 1: true}
	for spec: Dictionary in p.get("nodes", []):
		var id := int(spec.id)
		var cls: String = str(spec.type).trim_prefix("VisualShaderNode")
		if ids.has(id) or id < 2 or cls in ["Input", "Output", "GroupInput", "GroupOutput"] or cls.contains("Parameter") or cls.contains("Varying"):
			return R.err(R.BAD_PARAMS, "Invalid group node or duplicate ID. Use IDs >= 2 and context-independent nodes.")
		var made := Visual._make_node(cls)
		if R.is_err(made):
			return made
		var node: VisualShaderNode = made.value
		for key: String in spec.get("properties", {}):
			if key == "script" or key.begins_with("resource_") or key in Visual.NODE_INTERNAL_PROPS:
				return R.err(R.BAD_PARAMS, "Cannot set internal property '%s'." % key)
		var props := Visual._decode_node_props(node, "", spec.get("properties", {}))
		if R.is_err(props):
			return props
		for key: String in props.value:
			node.set(key, props.value[key])
		group.call("add_node", node, Vector2(300, 160 * (ids.size() - 2)), id)
		ids[id] = true
	var destinations := {}
	for edge: Array in p.connections:
		if edge.size() != 4:
			return R.err(R.BAD_PARAMS, "Expected four values per connection.")
		var a := int(edge[0])
		var b := int(edge[1])
		var c := int(edge[2])
		var d := int(edge[3])
		if not ids.has(a) or not ids.has(c) or destinations.has(Vector2i(c, d)) or not group.call("can_connect_nodes", a, b, c, d):
			return R.err(R.BAD_PARAMS, "Invalid connection %s." % str(edge))
		if group.call("connect_nodes", a, b, c, d) != OK:
			return R.err(R.BAD_PARAMS, "Cannot connect %s." % str(edge))
		destinations[Vector2i(c, d)] = true
	var mk := DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	if mk != OK:
		return R.godot_err("Creating shader folder", mk)
	var saved := RU.save(group, path)
	if not saved.is_empty():
		return saved
	if env.get("filesystem") != null:
		env.filesystem.call("update_file", path)
	else:
		RU.assign_uid(path)
	return R.ok({"path": path, "nodes": group.call("get_node_list"), "connections": group.call("get_node_connections")})
