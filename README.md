# FAIZAN TRUCK

A landscape-first 3D European-haulage game prototype built with Three.js, React, and Capacitor. This is a game, not a marketing site; sustained gameplay performance is still awaiting real-GPU validation.

## Current playable systems (prototype; not a complete commercial simulator)

- Original procedural 6×2 European cab-over tractor and articulated 13.35 m curtainsider trailer with modeled chassis, cab, cabin, wheels, fittings, and branded livery.
- Driver cockpit with live instrument texture, working steering wheel and gear selector, plus separately rendered rear-facing left/right/rear mirror views while in cockpit mode.
- Seven camera modes: exterior follow, cockpit, bonnet, front, left side, rear-facing reverse view, and draggable free camera. Camera switching does not reset vehicle state.
- Fixed-step, load-sensitive drivetrain: automatic or selectable 12-speed manual ratios, ignition state, reverse limiter, steering return, cargo-dependent pull/braking, suspension/bodily pitch and roll, wheel rotation, trailer articulation, fuel burn, off-road drag, and barrier damage. This is still a simplified game-physics model, not a validated tire/multibody solver.
- Original procedural Web Audio layers respond to RPM, throttle, cargo load, speed, cabin/exterior view, and weather; cues include start/stop, shifts, brake/air release, horn, indicators, and reverse warning. Master, engine, environment, traffic, and UI levels save locally. Audio is synthesized, not recorded truck-engine Foley.
- Functional low/high beams, brake/reverse/indicator lamps, animated windshield wipers, continuous 24-hour lighting, automatic night lights, and clear/cloudy/rain/fog environment presets with wet-road grip changes.
- Textured divided motorway with lane markings, barriers, signs, and an overpass, now backed by original alpine ridges and full-route tree/verge coverage with three distinct roadside forecourt landmarks. Their pumps, parking and service buildings are scenery props, not interactive refuelling/repair stations. Eight AI vehicles use six attributed vehicle models; traffic still has limited behavior.
- Three distance-gated delivery contracts save local balance/completions and apply cargo mass to driving. This is a small progression sample, not a full economy.
- Touch and keyboard controls, adjustable steering sensitivity, and LOW / MEDIUM / HIGH / ULTRA render presets.
- Capacitor Android project configured for landscape orientation, immersive UI, WebGL acceleration, and keep-awake while driving.

## Run the game

```bash
npm install
npm run dev
```

Open the Vite URL in a WebGL-capable browser. Keep the device in landscape. On touch screens, hold the on-screen steering and pedal controls. On desktop:

| Input | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` / `Space` | Brake |
| `A` / `←`, `D` / `→` | Steer |
| `C` | Change camera |
| `T` | Advance the time-of-day preset (continuous cycle remains configurable in Setup) |
| `L` | Toggle low-beam headlights |
| `E` | Start / stop engine |
| `K` | Toggle wipers |
| `X` | Toggle hazard lights |
| `H` (hold) | Horn |
| `[` / `]` | Shift down / up when Manual gearbox is selected |
| `P` | Pause / resume |
| `R` / `N` | Select reverse / neutral |

Use the on-screen D / N / R selector to return to Drive. Direction changes are guarded until the rig is nearly stopped.

## Checks

```bash
npm test
npm run build
```

The Node tests cover career saving and distance-gated payouts, continuous solar-time calculations plus live scene lighting/weather transitions, full-route forest/mountain/service-area generation, audio-mix persistence and engine response, acceleration, braking, reverse, steering, barrier collision, trailer articulation, the six bundled traffic models and their CC BY attribution, traffic placement/looping, and finite 3D model geometry. Earlier headless Chromium/SwiftShader checks verified page/canvas/model startup, career UI and local payout save (with test-injected distance), camera switching, rain, pause, and error-free asset loading. The latest browser smoke test is currently blocked because Chromium cannot start without `libnspr4.so`; the new controls and continuous lighting have not yet been browser-runtime verified. **Neither the earlier smoke run nor the current Node tests establish sustained driving performance:** validate gameplay on a physical GPU/device before treating performance as production-ready.

## Android

The native source is under `android/`; the web build and model assets are bundled locally, with no external runtime asset requests. To build on a machine with Android Studio, JDK 17+, and Android SDK 35 installed:

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

**The Android APK has not been built or device-tested in this sandbox.** The available environment has Node but no Java/JDK or Android SDK; an offline Gradle build stops before Gradle starts with `JAVA_HOME is not set`.

## Scope and honest limitations

This is the first playable milestone, not the final premium simulator. The player tractor/trailer and scenery are original procedural meshes/materials authored in project source and licensed under MIT; **the player truck still lacks a manufacturer-accurate third-party asset**. Six third-party road-vehicle models are used for AI traffic under CC BY 4.0; they are not covered by the project's MIT license. The road is a procedural game environment rather than a surveyed real-world route.

Traffic currently repeats a small set of mixed cars and trucks and does not yet perform collision avoidance, merging, or impact handling. The career board is an early local prototype: it offers three fixed loads, distance-gated payouts, and saves the balance/completed contracts in browser storage. Dealership/garage, vehicle purchases, expandable cargo selection, service/fuel-stop interactions, a production-grade rigid-body solver, and production APK signing/optimization are not implemented yet. Rain and weather are local gameplay prototypes; weather lacks a full meteorological simulation. See `ASSET_LICENSES.md` for the asset record.
