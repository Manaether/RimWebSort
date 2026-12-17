import React from 'react';

interface StyleFrame {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
}

const TOKEN_RE = /(<\/?(?:b|i|color|size)(?:=[^>]+)?>)/gi;

function sanitizeColor(raw: string): string | undefined {
  const clean = raw.trim().replace(/^["']|["']$/g, '');
  if (/^#[0-9a-fA-F]{3,8}$/.test(clean) || /^[a-zA-Z]{3,20}$/.test(clean)) {
    return clean;
  }
  return undefined;
}

export function renderUnityRichText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(TOKEN_RE);
  const stack: StyleFrame[] = [];
  const nodes: React.ReactNode[] = [];

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    if (!part) continue;
    const lower = part.toLowerCase();

    if (lower === '<b>') {
      stack.push({ bold: true });
      continue;
    }
    if (lower === '</b>') {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].bold) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }
    if (lower === '<i>') {
      stack.push({ italic: true });
      continue;
    }
    if (lower === '</i>') {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].italic) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }
    if (lower.startsWith('<color=')) {
      const val = part.slice(7, -1);
      stack.push({ color: sanitizeColor(val) });
      continue;
    }
    if (lower === '</color>') {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].color !== undefined) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }
    if (lower.startsWith('<size=')) {
      const num = Number(part.slice(6, -1).replace(/[^0-9.]/g, ''));
      const clamped = Number.isFinite(num) && num > 0 ? Math.min(22, Math.max(11, num * 0.72)) : undefined;
      stack.push({ size: clamped });
      continue;
    }
    if (lower === '</size>') {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].size !== undefined) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }

    const merged: StyleFrame = {};
    for (const f of stack) {
      if (f.bold) merged.bold = true;
      if (f.italic) merged.italic = true;
      if (f.color) merged.color = f.color;
      if (f.size) merged.size = f.size;
    }

    const style: React.CSSProperties = {};
    if (merged.bold) style.fontWeight = 600;
    if (merged.italic) style.fontStyle = 'italic';
    if (merged.color) style.color = merged.color;
    if (merged.size) style.fontSize = `${merged.size}px`;

    if (Object.keys(style).length === 0) {
      nodes.push(part);
    } else {
      nodes.push(
        <span key={idx} style={style}>
          {part}
        </span>
      );
    }
  }

  return <div className="whitespace-pre-wrap leading-relaxed text-[13px]">{nodes}</div>;
}
