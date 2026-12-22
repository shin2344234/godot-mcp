# Godot 4.8 feature audit

This covers the 87 feature entries on the [Godot 4.8 release page](https://godotengine.org/releases/4.8/) in page order, plus a [generated API comparison](godot-4.8-api.md). The comparison uses the official Windows standard builds 4.7.2 (ed1daf0bf) and 4.8 (6b1d9928d). The engine class count grew from 1,036 to 1,069.

**Scope.** A dedicated operation handles a workflow that needs validation, multiple steps or a new live engine API. Generic operations handle ordinary node and resource properties. Editor interactions and platform integrations can still require the actual editor, toolchain or device. This inventory does not imply a standalone MCP command for every engine symbol. It also does not certify platform behavior from a headless Windows test.

## Release coverage

Numbers refer to individual feature headings in the release page, excluding section headings. Names below are operations. Replace dots with underscores and prepend `godot_` for full-mode tool names.

| Entries | Change | Coverage and boundaries |
|---|---|---|
| 1 | 3D trails | `node.trail` creates Trail3D. Edit curves, materials, width, lifetime and distance limits with `node.set`. Runtime clearing remains a game script action. |
| 2, 72 | Android and Java setup, managed Gradle, library exports | `project.features` checks SDK directory presence. `export.android` creates managed Gradle APK, AAB and AAR presets. `export.run` uses installed templates. Install SDKs, accept licenses and configure signing in the editor or toolchain. |
| 3 | Fuzzy ranking | `code.fuzzy` calls FuzzySearch. Scores and zero-based indices refer to the supplied candidates. |
| 4, 15, 34 | Main-screen docks, 2D painter guidance, property clipboard | `editor.workspace` focuses a dock, selects a Node2D scene sample or writes a primitive Inspector clipboard value. Painting gestures and dock layout remain interactive. |
| 5 | Visual shader groups | `visual.shader_group` builds a new subgraph. Reference it in `visual.shader_graph` and validate the parent shader with `visual.shader_check`. The editor handles visual arrangement and interactive regrouping. |
| 6 | Texture mip streaming | `project.rendering`, `import.set`, `game.devices` and `game.device_set` cover persistent settings, asset import, telemetry, runtime overrides and flushing. |
| 7 | Spatial containers | `project.xr` configures the extension. `game.devices` and `game.device_set` inspect and request changes on an active supported runtime. Requests can be denied by the runtime. |
| 8 | Theme audio | `audio.theme_sound` assigns AudioStream resources. `resource.read` and `resource.set` handle saved Theme items. |
| 9 | Symbol renaming | `code.rename` already uses the language server, including preview. |
| 10–12 | Object formatting, child removal speed and main-thread handling | Engine internals used by existing save and scene operations. No separate control. |
| 13–14 | Reference callouts and quick settings help | `docs.class` and `docs.search` use versioned reference data. The editor owns tooltip presentation. |
| 16 | Skeleton modifiers and skin scaling | `node.bone_adjuster` and `node.skin_scale` support a Skeleton3D and a named bone. Modifier properties also work through `node.set`. |
| 17–20 | Freelook inertia, grid axis override, octant display and sticky tree items | Set GridMap debug properties through `node.set`. Navigation preferences and tree behavior remain editor UI. |
| 21–23 | Auto-sizing labels, SpinBox formatting and tabs | `node.add` and `node.set` accept `resize_font_to_fit`, `format`, `plural_format` and `tab_sizing` on the corresponding classes. |
| 24–28 | Tree visibility gestures, script outline, filesystem, game canvas edits and resource creation | Use `node.set`, `code.symbols`, file operations, `game.edit` and `resource.create`. Native drag gestures and dialog layouts stay in Godot. |
| 29–33 | Deprecation warnings, embedded controls, Inspector, replace preview and playing a scene | `docs.class` for API guidance, `files.search` before `files.edit`, `run.start` for a specific scene. No remote control of native preview dialogs. |
| 35–43 | Toolbars, metadata, enums, project upgrades, color picker, taskbar, embedding, previews and 2D panels | Editor presentation or migration choices. Use `node.get`, `docs.class`, `game.perf` and screenshots for inspection. The server never auto-upgrades projects. |
| 44–45 | Makima and AnimationTree observers | `anim.edit` and `anim.read` round-trip `makima` and `makima_angle`. `game.time` can await a configured observer signal. |
| 46–48 | Export filtering, macOS architectures and alpha coverage | `export.presets` lists options. `export.preset_set` accepts `binary_format/architecture`. `import.set` accepts `mipmaps/preserve_alpha_test_coverage` and `mipmaps/alpha_test_threshold` on regular textures. Filtering the UI is editor-only. |
| 49–53 | Controller touchpads, long presses, gyro calibration, orientation and focus | `game.devices` reads fingers, pressure and rotation. `game.device_set` sets calibration or simulated orientation. `game.input` supports touch `long_press`. Focus defaults are applied by the engine. |
| 54 | Pseudolocalization | `game.device_set` previews in the game. The editor preview switch remains in the editor. |
| 55–56 | Physics result objects and rigid body velocities | `game.physics` calls all six result-object methods and both velocity methods in 2D and 3D. Each MCP call owns its result, with up to 32 intersections or collision pairs. |
| 57–59 | Atlas refresh, directional contact shadows and multi-bounce occlusion | `project.rendering` toggles lighting options. Set Light3D `shadow_contact_shadows_allow` and `shadow_contact_shadows_blur` with `node.set`. Low-level texture replacement requires renderer-owned handles in game code. |
| 60–65 | Shader coercion, ASTC, lightmap specular, float formatting, fog and Compatibility decals | Use shader resources, importer quality settings, LightmapGI `specular_intensity`, Environment properties and Decal nodes. Compiler changes are automatic. Direct Image compression is a scripting API. |
| 66–70 | Multiview projection, visionOS, XREAL, camera tracking and WebXR | `node.set` configures XRCamera3D `tracker`. Spatial container tools cover the runtime extension. Native view projections, device runtimes and browser XR require target-specific testing. |
| 71, 73–76 | Mobile accessibility, touch, display orientation, Apple package integration and CoreAudio | Control properties, input simulation and project settings use existing tools. Test screen readers, physical devices, Swift packages and idle audio on their target platforms. |
| 77–78 | Browser editor transport and sample audio | Engine-specific front end and audio backend. The local editor bridge uses WebSocket and does not connect to the web editor via MessagePort. |
| 79–80 | Toast notifications and Windows high-rate pointer input | `game.display` requests Windows toast display/dismissal or an IME exclusion rectangle. Mouse polling improvements are automatic. |
| 81–84 | .NET optimization, IgnoreMember, interop and .NET 10 | Source and project files are editable through file tools. Building and verifying managed projects requires a matching .NET editor and SDK. |
| 85–87 | GDScript string comments, shutdown and diagnostics | `script.validate` and `code.diagnostics` use the selected engine. Shutdown and underline drawing are engine behavior. |

## Using the new operations

Run `godot_project_features` first. Pass `type` for the class's own stored properties, public methods and signals. Capabilities follow the selected backend, which can be a different version from a command-line executable. The 4.7 catalog remains discoverable. Unsupported features return an error before a write. Importer validation reports an unsupported importer as a bad parameter.

- **Scenes** — Pass `scene` when headless. For `node.trail` and `node.bone_adjuster`, supply an optional `parent`, `name` and `properties`. Use `{"path":".","bone":"Hip","scale":[2,1,1]}` for `node.skin_scale` on a scene rooted at Skeleton3D.
- **Rendering** — For example, use `{"streaming":true,"min_lod":0,"max_lod":4,"memory_budget_mb":256,"contact_shadows":true,"multi_bounce":true}`. Restart to apply. Set `importer` to `streamed_texture_2d` on an eligible image. Use `import.get` with `full:true` to inspect options.
- **Visual shaders** — Give a new `.tres` path, group name, inputs and outputs as arrays of `{name,type}`, internal nodes with unique IDs starting at 2, and connections `[source,port,destination,port]`. ID 0 supplies inputs and 1 receives outputs. A pass-through float group needs one float port each way and `[[0,0,1,0]]`. Add a `Group` node with `properties.group` pointing to the saved resource. Existing files are protected.
- **Theme sounds** — Use `{"path":"res://ui.tres","create":true,"control":"Button","event":"pressed_sound","sound":"res://click.wav"}`. Omit create to edit a Theme. Check the control's class reference for supported event names.
- **Editor and search** — Pass `action` and `value` to `editor.workspace`. Use `dock` with a dock name, `paint` with a scene path or `clipboard` with a primitive. For `code.fuzzy`, pass `query`, up to 500 `targets`, optional `case_sensitive` and a `limit` of 1–100.
- **Exports and XR** — Pass a preset `name`, `format` of `apk`, `aab` or `aar` and optional `minification` to `export.android`. SDK directory checks do not prove a working build chain. For `project.xr`, pass `enabled`, optional `mode` of `bounded` or `immersive` and three positive `bounds` dimensions. Enable OpenXR and use compatible hardware.
- **Live devices** — Start a game and pass its `run_id` if multiple games are running. Use `game.devices` to inspect state. In `game.device_set`, pass an action and value. Use an integer for `budget_mb`, `min_lod` or `max_lod`, true for `flush`, a boolean for `pseudolocalization`, `xr_visible` or `gyro` (also pass device for gyro), a mode string for `xr_mode` and a quaternion array for `orientation`.
- **Display** — In a windowed game use `game.display` with action `ime` and `rect:[x,y,width,height]`. The game must enable IME. On Windows `toast` with `title` and `text` displays a desktop notification. Use `hide` with the returned `id`. No notification is sent during the tests.
- **Animation** — Assign an observer resource to the AnimationTree parameter first, for example an AnimationNodeObserverOneShot at `parameters/Shot/observer`. Then use `game.time` with `{"action":"wait_for","node":"Tree","observer":"Shot","signal":"started","timeout_ms":3000}`. A missing observer returns an error without changing the game.
- **Physics** — Supply `node` in the target world. Use `intersect_ray` with `to`, or `intersect_point`. Both start at `at` or the node's global position. For `intersect_shape`, `collide_shape`, `get_rest_info` or `cast_motion`, select a CollisionShape node. Its parent collision object is excluded. Pass `motion` for a cast. Optional `mask` and `areas` control filtering. For `velocity` or `local_velocity`, select a RigidBody and provide `at` in world or local coordinates.

## Reproducing the audit

Run each engine with `--headless --dump-extension-api-with-docs` in a separate empty directory. Then run `node scripts/audit-godot-api.mjs 47/extension_api.json 48/extension_api.json` from the checkout, adjusting the input paths. This compares public declarations in those builds, including additions, removals and changed signatures or values. Documentation and low-level layout tables are excluded. The removed entries are AnimationNodeBlendSpace2D's triangles property and three GDScriptTextDocument methods. None is called by the new operations.

Run the server tests separately with each `GODOT_BIN`. On Windows set `DISPLAY` to a nonempty value to opt into native windows and run the game-view and game-input suites serially on an interactive desktop. Input tests can move the pointer. The feature tests use copies of the sample project, synthetic scenes and a real stdio server. They do not install platform SDKs, sign packages or drive external hardware.
