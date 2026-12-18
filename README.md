# FAIZAN TRUCK

A landscape-first 3D European-haulage game prototype built with Three.js, React, and Capacitor. This is a game, not a marketing site; sustained gameplay performance is still awaiting real-GPU validation.

## Prototype systems integrated

- Brand-neutral, original 3D 6×2 cab-over tractor with modeled grille, projector lights, mirrors, cab glass, chassis, tanks, exhaust, fenders, rims, tyre details, and a separate articulated 13.35 m curtainsider trailer.
- Driver-seat view with a 3D steering wheel, dash, lit instrument screen, seats, selector, windscreen, and side mirrors. `C` cycles FOLLOW → COCKPIT → BONNET.
- A long divided motorway with textured asphalt, lane markings, central barrier, guard rails, European direction signs, a road overpass, rolling terrain, broadleaf trees, and a rest stop.
- Fixed-step driving dynamics for throttle, brake, steering, automatic ratios, reverse/neutral, suspension pulse, wheel spin, trailer yaw follow, fuel use, off-road drag, and barrier contact.
- Eight moving AI traffic vehicles using six licensed sedan, hatchback, SUV, van, box-truck, and semi models in opposite and adjacent carriageways. Vehicles follow the road bends; this remains a prototype traffic sample, not collision-aware traffic.
- A lightweight career/delivery loop with three selectable freight loads, distance-gated delivery payouts, and local browser save data. This is a demo progression system, not a full career economy or dealership.
- Touch pedals/steering, keyboard input, day/dusk/night presets, headlights, rain streaks and wet-road handling, and Low / Medium / High / Ultra render presets.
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
| `T` | Cycle day / dusk / night |
| `L` | Headlights |
| `R` / `N` | Select reverse / neutral |

Use the on-screen D / N / R selector to return to Drive. Direction changes are guarded until the rig is nearly stopped.

## Checks

```bash
npm test
npm run build
```

The Node tests cover career saving and distance-gated payouts, acceleration, braking, reverse, steering, barrier collision, trailer articulation, the six bundled traffic models and their CC BY attribution, traffic placement/looping, and finite 3D model geometry. Headless Chromium/SwiftShader checks verified page/canvas/model startup, career UI and local payout save (with test-injected distance), camera switching, rain, pause, and error-free asset loading. **Those checks do not establish sustained driving performance:** in this software-rendered sandbox, the animation loop advances very slowly or intermittently even at Low quality; validate on a physical GPU/device before treating performance as production-ready.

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

Traffic currently repeats a small set of mixed cars and trucks and does not yet perform collision avoidance, merging, or impact handling. The career board is an early local prototype: it offers three fixed loads, distance-gated payouts, and saves the balance/completed contracts in browser storage. Dealership/garage, vehicle purchases, expandable cargo selection, service/fuel-stop interactions, a production-grade rigid-body solver, and production APK signing/optimization are not implemented yet. Rain is a local visual/weather prototype, and the day presets are discrete rather than a continuous clock. See `ASSET_LICENSES.md` for the asset record.
