// Old templates predate both settings. Keep defaults in sync with wheel_private.command.
export const defaults = { duration: 5, speed: 1 };

export function motionSettings({duration, speed} = {}) {
  return {
    duration: Number.isInteger(duration) && duration >= 3 && duration <= 30 ? duration : defaults.duration,
    speed: Number.isInteger(speed * 2) && speed >= 0.5 && speed <= 3 ? Number(speed) : defaults.speed,
  };
}

export function spinMotion(room) {
  const {duration, speed} = motionSettings(room);
  const fraction = room.winner / room.labels.length;
  // The server's slot fixes the final angle. Choose the closest number of
  // full turns to the requested average speed, within half a turn.
  const turns = Math.round(duration * speed + fraction) - fraction;
  const durationMs = duration * 1000;
  return { durationMs, stopDegrees: 360 * turns };
}

// Integrate a continuous speed profile: accelerate, cruise, then brake.
// Absolute progress lets a late joiner render the current frame immediately.
export function spinProgress(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const ramp = 0.1;
  const brake = 0.4;
  const distance = 1 - (ramp + brake) / 2;
  if (t < ramp) return t * t / (2 * ramp * distance);
  if (t > 1 - brake) return 1 - (1 - t) ** 2 / (2 * brake * distance);
  return (t - ramp / 2) / distance;
}
