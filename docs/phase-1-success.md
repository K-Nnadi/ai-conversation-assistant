# Phase 1 success criteria

The Windows desktop proof of concept is complete when all of the following are true:

1. The overlay is a normal, visible, always-on-top window with start, pause, resume, and stop controls.
2. Capture starts only after an explicit user action.
3. WASAPI loopback records the selected output endpoint, including headphone playback when that endpoint is selected.
4. The overlay shows live capture state and audio level.
5. Pause freezes capture; stop and window close release the device.
6. Local playback continues while capture is running.
7. Silence, device listing, and missing-device errors are handled without crashing.
8. Automated tests cover the capture state machine, bounded queue, and level math.

Hardware loopback is a local check. CI compiles the desktop app and runs unit tests; it does not require a physical audio device.

## Verification on this Windows Server VM

This VM had no physical sound hardware. After enabling Windows Audio and installing VB-Audio Virtual Cable, the overlay listed `CABLE Input (VB-Audio Virtual Cable)` and captured a looping 440 Hz test tone:

- Start moved the overlay to `CAPTURING`.
- Peak settled near `0.488`, RMS near `0.342`, and the frame counter increased with zero queue overruns.
- Pause moved the overlay to `PAUSED`, zeroed the meter, and froze the frame counter.
- Resume restored capture.
- Stop returned the overlay to `IDLE`, zeroed the meter, and reset the frame counter.

Playback of the test tone continued while capture was running.
