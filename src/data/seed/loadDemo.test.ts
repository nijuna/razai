import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { loadDemoStudent } from './loadDemo';
import { getDb, releaseDb } from '../workspace';
import { createRepositories } from '../repositories';

const NOW = '2026-10-26T03:00:00.000Z';
const TZ = 'Asia/Karachi';

describe('loadDemoStudent', () => {
  beforeEach(async () => {
    releaseDb('demo');
    releaseDb('user');
    await Dexie.delete('razai-demo');
    await Dexie.delete('razai-user');
  });

  it('seeds the demo database in one pass', async () => {
    const r = await loadDemoStudent(NOW, TZ);
    expect(r.counts.courses).toBe(4);
    expect(r.counts.notes).toBe(8);
    expect(r.counts.segments).toBeGreaterThan(20);
    expect(r.counts.gapSignals).toBe(5);
    expect(r.counts.secrets).toBe(0);
    const db = getDb('demo');
    expect((await db.settings.get('settings'))?.timeZone).toBe(TZ);
    expect((await db.meta.get('demoAnchorMonday'))?.value).toBe(r.anchorMonday);
  });

  it('Reset Demo replaces demo data and never touches the user workspace', async () => {
    const user = createRepositories(getDb('user'), () => NOW);
    await user.courses.put({ id: 'mine', code: 'PHIL101', title: 'Ethics', color: '#fff', credits: 3, gradeScale: [] });

    await loadDemoStudent(NOW, TZ);
    const demo = getDb('demo');
    await demo.courses.put({ ...(await demo.courses.get('c-cs201'))!, title: 'Edited' });
    await loadDemoStudent(NOW, TZ); // reset

    expect((await getDb('demo').courses.get('c-cs201'))?.title).toBe('Data Structures');
    expect(await getDb('demo').courses.count()).toBe(4);
    expect(await getDb('user').courses.count()).toBe(1);
    expect((await getDb('user').courses.get('mine'))?.code).toBe('PHIL101');
  });
});
