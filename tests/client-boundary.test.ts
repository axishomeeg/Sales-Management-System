import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { emptyOrderForm } from '@/features/orders/form-state';

// Regression guard: a server page calling a plain function exported from a 'use client' module crashes at
// runtime with "(0, x.y) is not a function" (the build does NOT catch it). Client modules may export only
// React components (PascalCase) and types.
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

describe('client/server boundary', () => {
  const files = walk(path.join(__dirname, '../src')).filter((f) => /^\s*['"]use client['"]/.test(fs.readFileSync(f, 'utf8')));

  it('finds the client modules', () => expect(files.length).toBeGreaterThan(0));

  it.each(files.map((f) => [path.relative(path.join(__dirname, '..'), f), f]))(
    '%s exports only components and types',
    (_name, file) => {
      const src = fs.readFileSync(file as string, 'utf8');
      const bad: string[] = [];
      for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/gm)) {
        if (!/^[A-Z]/.test(m[1])) bad.push(m[1]);
      }
      expect(bad, `non-component exports in a 'use client' file: ${bad.join(', ')}`).toEqual([]);
    },
  );
});

describe('order form defaults', () => {
  it('emptyOrderForm is a callable plain function', () => {
    const f = emptyOrderForm();
    expect(f.status).toBe('new');
    expect(f.order_type).toBe('normal');
    expect(f.items).toHaveLength(1);
  });
});
