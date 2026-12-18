import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const SKILLS_ROOT = path.join(REPO_ROOT, '.agents', 'skills');
const ROOT_DOCS = ['AGENTS.md', 'ROADMAP.md', 'PROGRESS.md', 'CHANGELOG.md', 'README.md'] as const;
const ANTIGRAVITY_RULE_BYTE_LIMIT = 24_000;
const CLAUDE_ONLY_TOKENS = [
  '${CLAUDE_SESSION_ID}',
  '${CLAUDE_SKILL_DIR}',
  '${CLAUDE_PLUGIN_ROOT}',
  '${CLAUDE_PROJECT_DIR}',
  '$ARGUMENTS',
] as const;

function parseYamlFrontmatter(content: string, skillPath: string): Record<string, string> {
  const normalized = content.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    throw new Error(`Missing or malformed YAML frontmatter in ${skillPath}`);
  }

  const fields: Record<string, string> = {};
  let currentKey: string | null = null;

  for (const line of match[1].split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z0-9_-]+):(.*)$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      const rawValue = keyMatch[2].trim();
      if (rawValue === '|' || rawValue === '>') {
        fields[currentKey] = '';
      } else {
        fields[currentKey] = rawValue.replace(/^(['"])(.*)\1$/, '$2');
      }
      continue;
    }

    if (/^\s+/.test(line) && currentKey !== null) {
      const fragment = line.trim();
      fields[currentKey] = fields[currentKey] ? `${fields[currentKey]} ${fragment}` : fragment;
      continue;
    }

    throw new Error(`Unexpected frontmatter line in ${skillPath}: ${line}`);
  }

  return fields;
}

describe('agent workflows and repository docs', () => {
  it('keeps required root documentation files present and AGENTS.md within Antigravity byte limit', () => {
    for (const filename of ROOT_DOCS) {
      const filePath = path.join(REPO_ROOT, filename);
      expect(fs.existsSync(filePath), `${filename} should exist at repo root`).toBe(true);
      expect(fs.statSync(filePath).isFile(), `${filename} should be a file`).toBe(true);
    }

    const agentsMd = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8');
    expect(Buffer.byteLength(agentsMd, 'utf8')).toBeLessThanOrEqual(ANTIGRAVITY_RULE_BYTE_LIMIT);
  });

  it('keeps every project skill cross-host compatible for Codex and Antigravity', () => {
    expect(fs.existsSync(SKILLS_ROOT)).toBe(true);
    const skillDirs = fs
      .readdirSync(SKILLS_ROOT, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort();

    expect(skillDirs.length).toBeGreaterThan(0);

    for (const skillName of skillDirs) {
      const skillDir = path.join(SKILLS_ROOT, skillName);
      const skillMdPath = path.join(skillDir, 'SKILL.md');
      const openaiYamlPath = path.join(skillDir, 'agents', 'openai.yaml');

      expect(fs.existsSync(skillMdPath), `${skillName}/SKILL.md must exist`).toBe(true);
      const skillContent = fs.readFileSync(skillMdPath, 'utf8');

      const frontmatter = parseYamlFrontmatter(skillContent, skillMdPath);
      expect(Object.keys(frontmatter).sort()).toEqual(['description', 'name']);
      expect(frontmatter.name).toBe(skillName);
      expect(frontmatter.description.trim().length).toBeGreaterThan(0);

      for (const token of CLAUDE_ONLY_TOKENS) {
        expect(skillContent, `${skillName}/SKILL.md must not contain ${token}`).not.toContain(token);
      }
      expect(skillContent, `${skillName}/SKILL.md must not contain \${CLAUDE_*} tokens`).not.toMatch(
        /\$\{CLAUDE_[A-Z0-9_]+\}/,
      );

      expect(fs.existsSync(openaiYamlPath), `${skillName}/agents/openai.yaml must exist`).toBe(true);
      const openaiYaml = fs.readFileSync(openaiYamlPath, 'utf8');
      expect(openaiYaml.trim().length).toBeGreaterThan(0);
      expect(openaiYaml).toContain('interface:');

      if (skillName.startsWith('swarm-')) {
        expect(skillContent, `${skillName}/SKILL.md must mention Antigravity`).toMatch(/Antigravity/i);
        expect(skillContent, `${skillName}/SKILL.md must mention the Antigravity swarm tool`).toMatch(
          /`swarm`|\bswarm\s+tool\b/i,
        );
      }
    }
  });
});
