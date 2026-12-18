# Putting Superscreen on a photo frame

Cheap Wi-Fi photo frames (Frameo, Uhale and the many no-name brands on Amazon) are Android tablets with a nice big touchscreen, locked to a single photo app. With some patience you can replace that app with a full-screen browser that shows Superscreen.

**Start with Wes Bos's [photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard).** It has a guide for each of dozens of frame models and a ready-made kiosk app. This page is a summary of how the process goes, plus things learned the hard way.

> ⚠️ You're modifying a device's firmware. Back it up first (the guides show how), go slowly, and accept that you might brick a $70 frame. If that sounds like no fun, use a tablet instead. It works just as well.

## The steps

1. **Pick a frame that's known to work.** Check the [device index](https://github.com/wesbos/photo-frame-dashboard/blob/main/docs/devices.md). Look up the board in Settings → About before you start, because frames sold under the same name can have different insides. A 15.6" frame is a great kitchen size.
2. **Get ADB access** (Android's debugging connection over USB). On some frames it's on out of the box; on others it takes a few tricks. Your model's guide covers this.
3. **Back up the firmware** before you change anything.
4. **Install the kiosk app** from `dashboard/kiosk/` in that repo, set it as the home app, and point it at `https://your-project.vercel.app/?k=YOUR_FRAME_TOKEN`.
5. **Turn off the original photo app** so it doesn't take the screen back: `adb shell pm disable-user net.frameo.frame` (Frameo). Disable any vendor updater too, so an update doesn't undo your work. `pm enable` reverses this.

## Things learned the hard way

- **Cables:** many frames won't connect over USB-C-to-USB-C. Use a **USB-A to USB-C** data cable, through a hub if your laptop only has USB-C ports.
- **Old browser engine:** some frames ship with an ancient Android System WebView (version 74 on one Android 10 frame). Modern CSS won't render properly on it. If the screen looks broken, check the WebView version (`adb shell dumpsys webviewupdate`) and look in the repo for how others have updated it on your board.
- **Boot screen:** on some frames, the original app is what ends the boot animation. After you disable it, the frame can sit on the boot logo forever. The guides cover fixes.
- **Sound and mic:** most frames have a speaker but no microphone. A USB speakerphone is the easiest way to add one.
- **Let Claude Code drive.** ADB is a command-line tool, and these frames are poorly documented, so an AI coding agent is genuinely good at this. Plug in the frame, open the photo-frame-dashboard repo in Claude Code, tell it which frame you have, and work through it together. Read each command before you approve it.

## Without hacking anything

- **Android tablet:** install a kiosk browser (Fully Kiosk Browser is popular) and set the start URL.
- **iPad:** open the link in Safari, tap Share → Add to Home Screen, then use Guided Access to lock it to that app.
- **Old laptop or a monitor with a Raspberry Pi:** run Chrome with `--kiosk https://your-project.vercel.app/?k=…`. Touch is nice to have but not required.
