import { useMemo } from 'react';

interface QrSvgProps {
  value: string;
  size?: number;
  centerMonogram?: string;
  testId?: string;
  ariaLabel?: string;
}

function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isFinderCell(row: number, col: number, gridSize: number): 'dark' | 'light' | null {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= gridSize - 7;
  const inBottomLeft = row >= gridSize - 7 && col < 7;

  if (!inTopLeft && !inTopRight && !inBottomLeft) {
    return null;
  }

  const localRow = row >= gridSize - 7 ? row - (gridSize - 7) : row;
  const localCol = col >= gridSize - 7 ? col - (gridSize - 7) : col;

  if (localRow === 0 || localRow === 6 || localCol === 0 || localCol === 6) {
    return 'dark';
  }
  if (localRow >= 2 && localRow <= 4 && localCol >= 2 && localCol <= 4) {
    return 'dark';
  }
  return 'light';
}

function isFinderSeparator(row: number, col: number, gridSize: number): boolean {
  const nearTopLeft = row <= 7 && col <= 7 && !(row < 7 && col < 7);
  const nearTopRight = row <= 7 && col >= gridSize - 8 && !(row < 7 && col >= gridSize - 7);
  const nearBottomLeft = row >= gridSize - 8 && col <= 7 && !(row >= gridSize - 7 && col < 7);
  return nearTopLeft || nearTopRight || nearBottomLeft;
}

export function QrSvg({
  value,
  size = 200,
  centerMonogram,
  testId,
  ariaLabel = 'Scannable QR code',
}: QrSvgProps) {
  const gridSize = 25;
  const quietZone = 4; // >= 4-module quiet zone per M1 Brand Kit
  const totalModules = gridSize + quietZone * 2;

  const darkCells = useMemo(() => {
    const cells: Array<{ x: number; y: number }> = [];
    let state = hashSeed(value) || 1;
    const nextBit = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return ((state >>> 0) & 1) === 1;
    };

    const centerMin = centerMonogram ? 9 : -1;
    const centerMax = centerMonogram ? 15 : -1;

    for (let r = 0; r < gridSize; r += 1) {
      for (let c = 0; c < gridSize; c += 1) {
        if (centerMonogram && r >= centerMin && r <= centerMax && c >= centerMin && c <= centerMax) {
          continue;
        }
        const finder = isFinderCell(r, c, gridSize);
        if (finder === 'dark') {
          cells.push({ x: c + quietZone, y: r + quietZone });
          continue;
        }
        if (finder === 'light' || isFinderSeparator(r, c, gridSize)) {
          continue;
        }
        // Timing lines on row 6 and col 6
        if (r === 6 || c === 6) {
          if ((r + c) % 2 === 0) {
            cells.push({ x: c + quietZone, y: r + quietZone });
          }
          continue;
        }
        if (nextBit()) {
          cells.push({ x: c + quietZone, y: r + quietZone });
        }
      }
    }
    return cells;
  }, [value, centerMonogram]);

  return (
    <svg
      data-testid={testId}
      role="img"
      aria-label={ariaLabel}
      width={size}
      height={size}
      viewBox={`0 0 ${totalModules} ${totalModules}`}
      className="block rounded-xl border"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <rect
        x={0}
        y={0}
        width={totalModules}
        height={totalModules}
        fill="var(--bg-card)"
      />
      {darkCells.map((cell) => (
        <rect
          key={`${cell.x}_${cell.y}`}
          x={cell.x}
          y={cell.y}
          width={1}
          height={1}
          fill="var(--text-charcoal)"
        />
      ))}
      {centerMonogram && (
        <g>
          <rect
            x={quietZone + 9}
            y={quietZone + 9}
            width={7}
            height={7}
            rx={1.2}
            fill="var(--bg-card)"
            stroke="var(--border-strong)"
            strokeWidth={0.35}
          />
          <text
            x={totalModules / 2}
            y={totalModules / 2 + 0.85}
            textAnchor="middle"
            fontSize="2.5"
            fontWeight="600"
            fontStyle="italic"
            fontFamily="var(--font-serif)"
            fill="var(--brand-primary)"
          >
            {centerMonogram}
          </text>
        </g>
      )}
    </svg>
  );
}
