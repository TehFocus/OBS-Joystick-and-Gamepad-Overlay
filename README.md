# TehF0cus' OBS-Joystick-and-Gamepad-Overlay

Shows your joystick, throttle, pedals, wheel, or gamepad live in OBS, on Windows, Linux and Mac. It finds every connected controller by itself, and you choose in an editor what appears.

Screenshot of the webview:
<br>

<img src="image3.png" alt="Web interface look" width="60%">
<br>


Showcase from my stream:
<img src="image4.png" alt="Ingame view/stream" width="30%">

## Video

Below is a video demonstrating the functionality of Stick Overlay:

<iframe width="560" height="315" src="https://www.youtube.com/embed/3ZGVDqwR7hA" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>

## Start it

- **Windows:** Install Python 3.9 or newer from [https://www.python.org/downloads/](https://www.python.org/downloads/), then double-click `start.bat`.
- **Linux:** Run `sh start.sh`.
- **Mac:** Run `sh start.sh`. The first start downloads one package (pygame-ce).

Leave the window open while you stream. Close it to stop. To try it without a controller, run `start.bat --demo` or `sh start.sh --demo`.
## Set up your overlay

1. Open [http://127.0.0.1:8787/setup](http://127.0.0.1:8787/setup) in your browser.
2. Click **Add stick**, **Add axis bar**, **Add button**, or **Add D-pad**, then move or press the control you want. The editor detects which one it was.
3. Click anything on the overlay to change its name, action tag, colors, opacity, size, and position. Drag to move, drag the blue corner to resize.

On the first start, the setup page opens by itself and shows every controller it found: joysticks, throttles, pedals, wheels, yokes and gamepads. You start with an example layout. Click **Match my controls step by step**, and the editor asks you to move or press each control in turn. You can skip or remove any of them, or start with an empty overlay.

To do this again later, click **Check controllers** on the left side of the editor.

Changes are saved in `config.json` and show in OBS at once. To go back to the example layout, close Stick Overlay and delete `config.json`.

## Show a whole gamepad

Click **Add gamepad**. It draws your gamepad with every button, stick, trigger, trackpad and D-pad in its real place, and each one lights up when you use it.

- Xbox controllers, PlayStation 4 and 5 controllers and both Steam Controllers are matched by themselves. With several connected, choose the right one under **Controller**, or click **Add as gamepad** in the list on the left.
- For any other gamepad, choose the closest drawing under **Drawn as**, then click **Match step by step**.
- Turn off **Show controls without an input** to hide what your gamepad does not have. Under **All controls** you can change or remove single inputs.

## Shapes and colors

Select one or more elements and open a tab on the right side of the editor.

- **Shape:** choose a visual preset: Rounded, Visor, Console, Slot, Head-up or Scope.
- **Colors:** set the main color, background, outline, details, shadow and text. The first four can be a gradient at any angle.

**Use this shape, colors and text size everywhere** copies the look to the whole profile.

## Profiles

Make one profile per game with **New** or **Duplicate** at the top of the editor. Each profile has its own layout, look and OBS address, such as `http://127.0.0.1:8787/?profile=space-game`. You can use several at the same time. Renaming a profile does not change its address.

## Calibrate an axis

Click **Calibrate** next to an axis in the editor.

- A stick or rudder that does not rest at 0: let go of it and click **This is 0**.
- A throttle that does not reach its ends: move it to each end and click **Lowest** or **Highest** there.

Calibration counts in every profile. It only changes the overlay, not the controller or your games.

## Use less CPU

With nothing selected, the right side of the editor shows **Updates**. Choose real time, or a number of updates per second for this profile. Close the editor while you stream, because it always reads in real time.

## Add it to OBS

1. Start Stick Overlay first.
2. In OBS, add a source of type **Browser**.
3. Leave **Local file** off and paste the address from **Copy OBS address for this profile** as the URL.
4. Set the width and height to the overlay size in the editor (800 x 450 at first).

## Troubleshooting

- **The overlay is empty in OBS:** OBS was opened before Stick Overlay. Open the source's properties and click **Refresh cache of current page**.
- **The overlay is faded:** The Stick Overlay window was closed. Start it again.
- **An axis shows "–":** Windows reports an axis only after it moves. Move it once.
- **A Steam Controller does not show up:** Press a button on it. It is read directly on Windows (2026 model by cable, puck or Bluetooth, 2015 model by cable or receiver). On Linux it needs a kernel that supports it as a gamepad.
- **It stops while a game that runs as administrator has focus:** Run `start.bat` as administrator too.
- **The port is in use:** Change `port` in `config.json`, and the address in OBS.

## Tested with

Windows with VIRPIL sticks, throttle and pedals, and a Steam Controller. Linux, Mac and other controllers use the same program but have had much less testing. Please report what works and what does not.

## Credits

The stick drawing is adapted from [OBS Stick Overlay](https://github.com/tkarssli/obs-stick-overlay) by u/damnbino, under the MIT License in `LICENSE`.
This version was made by "TehF0cus", assisted by Claude Code.

Not made or approved by Microsoft, Sony, Valve or VIRPIL. Their product names belong to them and are only used to say which controllers work.

