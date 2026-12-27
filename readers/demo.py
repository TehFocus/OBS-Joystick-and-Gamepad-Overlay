"""Made-up controllers, for trying the overlay without hardware."""
import math
import time


def wanted(config):
    """The controllers that the layouts use: id -> (name, inputs)."""
    found = {}
    for profile in config["profiles"]:
        for element in profile["elements"]:
            for source in element["inputs"].values():
                if source:
                    name, inputs = found.setdefault(source["device"], (source["device_name"], set()))
                    inputs.add(source["input"])
    return found or {"demo:0001": ("Stick", set()), "demo:0002": ("Throttle", set())}


def run(state):
    devices = []
    for base_id, (name, inputs) in wanted(state.config).items():
        axes = sorted({"X", "Y", "Z"} | {i[5:] for i in inputs if i.startswith("axis:")})
        numbers = [int(i[7:]) for i in inputs if i.startswith("button:")]
        hats = sorted({1} | {int(i.split(":")[1]) for i in inputs if i.startswith("hat:")})
        device_id = state.connect(base_id, f"Demo {name}", axes, max([12, *numbers]), hats)
        devices.append((device_id, axes, sorted(numbers) or range(1, 13), hats))
    start = time.monotonic()
    while True:
        t = time.monotonic() - start
        beat = int(t * 2)
        direction = [(0, 1), (1, 0), (0, -1), (-1, 0)][beat % 4]
        for device_id, axes, numbers, hats in devices:
            state.update(
                device_id,
                {axis: round(math.sin(t * (0.7 + 0.35 * i) + i) * 0.8, 4) for i, axis in enumerate(axes)},
                {numbers[beat % len(numbers)]}, {hat: list(direction) for hat in hats})
        time.sleep(max(state.interval, 1 / 125))
