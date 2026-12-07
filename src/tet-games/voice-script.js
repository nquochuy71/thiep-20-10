export const voiceLines = [
  { key: 'intro', label: 'Con số gì đây?', repeats: 1, gap_ms: 500 },
  { key: 'rhyme', label: 'Con số gì đây, cờ ra mà con mấy?', repeats: 1, gap_ms: 650 },
  { key: 'decade', label: 'Con không / mười / hai / ba / bốn gì đây?', repeats: 1, gap_ms: 500 },
  { key: 'number', label: 'Đọc số vừa quay', repeats: 2, gap_ms: 1800 },
];

export const defaultLineGapMs = 700;

export function voiceLineSettings(round, line) {
  return round?.voice_script?.[line.key] ?? {
    enabled: true,
    repeats: line.key === 'number' ? (round?.voice_repeats ?? line.repeats) : line.repeats,
    gap_ms: line.key === 'number' ? (round?.voice_gap_ms ?? line.gap_ms) : line.gap_ms,
  };
}
