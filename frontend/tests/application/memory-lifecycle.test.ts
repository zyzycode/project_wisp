import { projectRelationship } from '../../src/domain/character/relationship-facets';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryLifecycle } from '../../src/application/services/memory-lifecycle';
import { MemoryDialogueReader } from '../../src/application/services/memory-dialogue-reader';
import { CharacterStateService } from '../../src/application/services/character-state.service';
import { projectCharacterMemory } from '../../src/application/services/character-memory-snapshot';
import type { MemoryRepositories } from '../../src/application/ports/memory-runtime';
import type { MemoryOperationContext, MemoryResult, PersistedCharacterStateSnapshot, PersistedChatMessage } from '../../src/application/ports/memory-repository.interface';

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function fixture(summary?: Pick<import('../../src/application/ports/summary').ISummaryRuntime, 'invalidate' | 'reset' | 'dispose'>, shutdownCapture?: () => Promise<void>) {
  vi.useFakeTimers(); vi.setSystemTime('2026-09-18T00:00:00.000Z'); let id = 0;
  const character = new CharacterStateService({ now: Date.now });
  const storage = {
    ready: Promise.resolve({ ok: true, value: undefined } as const),
    history: { appendTurn: vi.fn<MemoryRepositories['history']['appendTurn']>(async () => ({ ok: true, value: undefined })), getRecent: vi.fn<MemoryRepositories['history']['getRecent']>(async () => ({ ok: true, value: [] })), closeSession: vi.fn<MemoryRepositories['history']['closeSession']>(async () => ({ ok: true, value: undefined })), closeUnfinishedSessions: vi.fn<MemoryRepositories['history']['closeUnfinishedSessions']>(async () => ({ ok: true, value: undefined })) },
    episodes: { append: vi.fn<MemoryRepositories['episodes']['append']>(async () => ({ ok: true, value: undefined })) },
    facts: { upsert: vi.fn<MemoryRepositories['facts']['upsert']>(async fact => ({ ok: true, value: fact })), removeByKey: vi.fn<MemoryRepositories['facts']['removeByKey']>(async () => ({ ok: true, value: undefined })), list: vi.fn<MemoryRepositories['facts']['list']>(async () => ({ ok: true, value: [] })) },
    character: { load: vi.fn<MemoryRepositories['character']['load']>(async () => ({ ok: true, value: null })), save: vi.fn<MemoryRepositories['character']['save']>(async () => ({ ok: true, value: undefined })) },
    clear: { clearUserMemory: vi.fn<MemoryRepositories['clear']['clearUserMemory']>(async () => ({ ok: true, value: undefined })) },
    close: vi.fn(async () => {}), abort: vi.fn(async () => {}),
  };
  const start = vi.fn(), pause = vi.fn(), resume = vi.fn(), resetCommitted = vi.fn(), hydrate = vi.fn(), invalidateMemory = vi.fn();
  const lifecycle = new MemoryLifecycle({ shutdownCapture, ...(summary ? { summary } : {}), storage, character, scheduler: { setTimeout, clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }, now: Date.now, timestamp: () => new Date().toISOString(), createId: () => `id-${++id}`, toTimestamp: ms => new Date(ms).toISOString(), localMock: true, start, pause, resume, resetCommitted, hydrate, invalidateMemory });
  return { lifecycle, storage, character, start, pause, resume, resetCommitted, hydrate, invalidateMemory };
}
afterEach(() => vi.useRealTimers());
it('projects complete stored pairs regardless of reply origin and drops a pending read on reset', async () => {
  const f = fixture();
  const row = (id: string, conversationSessionId: string, role: PersistedChatMessage['role'], content: string): PersistedChatMessage => ({
    id, conversationSessionId, role, content, createdAt: new Date().toISOString(),
  });
  const rows = [
    row('orphan', 'old', 'assistant', 'Отдельная реплика'),
    row('motion-user', 'old', 'user', 'иди влево'),
    row('motion-ack', 'old', 'assistant', 'Иду влево.'),
    { ...row('chat-user', 'next', 'user', 'Что нового?'), memoryConfirmable: true as const },
    { ...row('chat-assistant', 'next', 'assistant', 'Привет!'), memoryConfirmable: true as const },
  ];
  await expect(f.lifecycle.readDialogueHistory()).resolves.toEqual({ ok: false, code: 'unavailable' });
  await f.lifecycle.initialize();
  f.storage.history.getRecent.mockResolvedValueOnce({ ok: true, value: rows });
  await expect(f.lifecycle.readDialogueHistory()).resolves.toEqual({ ok: true, pairs: [
    { userText: 'иди влево', assistantText: 'Иду влево.' },
    { userText: 'Что нового?', assistantText: 'Привет!' },
  ] });
  expect(f.storage.history.getRecent).toHaveBeenLastCalledWith(20, { generation: 0 });

  const pending = deferred<MemoryResult<readonly PersistedChatMessage[]>>();
  f.storage.history.getRecent.mockClear();
  f.storage.history.getRecent.mockReturnValueOnce(pending.promise);
  const read = f.lifecycle.readDialogueHistory();
  await vi.waitFor(() => expect(f.storage.history.getRecent).toHaveBeenCalledOnce());
  await f.lifecycle.reset();
  pending.resolve({ ok: true, value: rows });
  await expect(read).resolves.toEqual({ ok: false, code: 'stale' });
  await f.lifecycle.shutdown();
});
it('keeps one unsettled dialogue history read across stream replacement', async () => {
  const pending = deferred<Awaited<ReturnType<MemoryLifecycle['readDialogueHistory']>>>();
  const runtime = { readDialogueHistory: vi.fn(() => pending.promise) };
  const reader = new MemoryDialogueReader(() => runtime);
  reader.replaceStream('stream');
  await expect(reader.read({ streamId: 'wrong' })).resolves.toEqual({ ok: false, code: 'stale' });
  const read = reader.read({ streamId: 'stream' });
  reader.replaceStream('next');
  await expect(reader.read({ streamId: 'next' })).resolves.toEqual({ ok: false, code: 'busy' });
  expect(runtime.readDialogueHistory).toHaveBeenCalledOnce();
  pending.resolve({ ok: true, pairs: [{ userText: 'Что нового?', assistantText: 'Связь недоступна.' }] });
  await expect(read).resolves.toEqual({ ok: false, code: 'stale' });
  await expect(reader.read({ streamId: 'next' })).resolves.toMatchObject({ ok: true });
});
it('restores once before start, hydrates Mock and checkpoints only dirty state at five-second cadence', async () => {
  const f = fixture(); const saved = f.character.getState(); saved.relationship.friendship = 321; saved.relationship.familiarity = 321;
  f.storage.character.load.mockResolvedValue({ ok: true, value: projectCharacterMemory(saved, new Date().toISOString()) });
  f.start.mockImplementation(() => expect(f.character.getState().relationship.friendship).toBe(321));
  await f.lifecycle.initialize(); expect(f.lifecycle.getStatus()).toEqual({ mode: 'persistent', characterRestore: 'restored' });
  await vi.advanceTimersByTimeAsync(5000); expect(f.storage.character.save).not.toHaveBeenCalled();
  f.character.applyStimulus({ type: 'user_message', source: 'user', createdAt: new Date().toISOString(), text: 'hello' });
  await vi.advanceTimersByTimeAsync(4999); expect(f.storage.character.save).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1); expect(f.storage.character.save).toHaveBeenCalledTimes(1); await f.lifecycle.shutdown();
});
it('closes storage without saving defaults when shutdown interrupts snapshot restore', async () => {
  const f = fixture();
  const pending = deferred<MemoryResult<PersistedCharacterStateSnapshot | null>>();
  f.storage.character.load.mockReturnValueOnce(pending.promise);
  const initializing = f.lifecycle.initialize();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.storage.character.load).toHaveBeenCalledOnce();
  await f.lifecycle.shutdown();
  pending.resolve({ ok: true, value: projectCharacterMemory(f.character.getState(), new Date().toISOString()) });
  await initializing;
  expect(f.storage.character.save).not.toHaveBeenCalled();
  expect(f.storage.close).toHaveBeenCalledOnce();
  expect(f.start).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
it('first input starts defaults immediately and discards a late restore completely', async () => {
  const f = fixture(); const pending = deferred<MemoryResult<PersistedCharacterStateSnapshot | null>>();
  f.storage.character.load.mockReturnValue(pending.promise); const initialization = f.lifecycle.initialize(); await Promise.resolve(); await Promise.resolve();
  expect(f.lifecycle.admitInput()).toBe(true); expect(f.start).toHaveBeenCalledTimes(1);
  const old = f.character.getState(); old.relationship.friendship = 999; old.relationship.familiarity = 999;
  pending.resolve({ ok: true, value: projectCharacterMemory(old, new Date().toISOString()) }); await initialization;
  expect(f.character.getState().relationship.friendship).toBe(0); expect(f.hydrate).not.toHaveBeenCalled(); expect(f.storage.abort).toHaveBeenCalled();
  expect(f.lifecycle.getStatus()).toEqual({ mode: 'volatile', reason: 'unavailable' }); await f.lifecycle.shutdown();
});
it('enforces the ten-second deadline across restore reads, not only worker initialization', async () => {
  const f = fixture(); const pending = deferred<MemoryResult<PersistedCharacterStateSnapshot | null>>();
  f.storage.character.load.mockReturnValue(pending.promise); const initializing = f.lifecycle.initialize(); await vi.advanceTimersByTimeAsync(10_000);
  expect(f.start).toHaveBeenCalledTimes(1); expect(f.lifecycle.getStatus().mode).toBe('volatile'); pending.resolve({ ok: true, value: null }); await initializing; await f.lifecycle.shutdown();
});
it.each(['invalid', 'future', 'malformed-envelope'])('protects %s snapshot from automatic overwrite, including shutdown', async kind => {
  const f = fixture();
  f.storage.character.load.mockResolvedValue(kind === 'malformed-envelope' ? { ok: false, code: 'invalid_data' } : { ok: true, value: { snapshotVersion: kind === 'future' ? 7 : 1, state: {}, updatedAt: new Date().toISOString() } });
  await f.lifecycle.initialize(); expect(f.lifecycle.getStatus()).toEqual({ mode: 'persistent', characterRestore: kind === 'future' ? 'unsupported_snapshot' : 'invalid_snapshot' });
  await vi.advanceTimersByTimeAsync(10_000); await f.lifecycle.shutdown(); expect(f.storage.character.save).not.toHaveBeenCalled();
});
it('does not interpret a busy or failed snapshot read as an empty persisted character', async () => {
  const f = fixture(); f.storage.character.load.mockResolvedValue({ ok: false, code: 'busy' }); await f.lifecycle.initialize();
  expect(f.lifecycle.getStatus()).toEqual({ mode: 'volatile', reason: 'busy' }); await vi.advanceTimersByTimeAsync(5000); expect(f.storage.character.save).not.toHaveBeenCalled(); await f.lifecycle.shutdown();
});
it('reset stops admission, preserves state until commit, then clears it and rotates app identity', async () => {
  const f = fixture(); await f.lifecycle.initialize(); f.character.applyStimulus({ type: 'user_message', source: 'user', createdAt: new Date().toISOString(), text: 'hi' });
  const before = f.character.getState(); const pending = deferred<MemoryResult<void>>(); f.storage.clear.clearUserMemory.mockReturnValue(pending.promise);
  const resetting = f.lifecycle.reset(); expect(f.lifecycle.admitInput()).toBe(false); expect(f.character.getState()).toEqual(before); expect(f.pause).toHaveBeenCalledTimes(1);
  expect(f.storage.clear.clearUserMemory).toHaveBeenCalledWith({ generation: 1 });
  pending.resolve({ ok: true, value: undefined }); expect(await resetting).toEqual({ ok: true, value: undefined });
  expect(f.character.getState().relationship.friendship).toBe(0); expect(f.resetCommitted).toHaveBeenCalledTimes(1); expect(f.resume).toHaveBeenCalledTimes(1);
  await f.lifecycle.history.completed({ memoryGeneration: 0, user: { id: 'u', text: 'old', createdAt: new Date().toISOString() }, assistant: { id: 'a', text: 'old', createdAt: new Date().toISOString() } });
  expect(f.storage.history.appendTurn).not.toHaveBeenCalled(); await f.lifecycle.shutdown();
});
it('rollback retains character data while advancing the generation and invalidating old callbacks', async () => {
  const f = fixture(); await f.lifecycle.initialize(); f.character.applyStimulus({ type: 'user_message', source: 'user', createdAt: new Date().toISOString(), text: 'hi' }); const before = f.character.getState();
  f.storage.clear.clearUserMemory.mockResolvedValue({ ok: false, code: 'conflict' }); expect(await f.lifecycle.reset()).toEqual({ ok: false, code: 'conflict' });
  expect(f.character.getState()).toEqual(before); expect(f.lifecycle.currentGeneration()).toBe(1); expect(f.resetCommitted).not.toHaveBeenCalled(); expect(f.lifecycle.getStatus().mode).toBe('persistent'); await f.lifecycle.shutdown();
});
it('clears runtime after a committed database reset even when summary deletion fails', async () => {
  const summary = { invalidate: vi.fn(), reset: vi.fn(async () => ({ ok: false as const, code: 'unavailable' as const })), dispose: vi.fn() };
  const f = fixture(summary); await f.lifecycle.initialize();
  const previous = f.character.getState(); previous.relationship.friendship = 321; previous.relationship.familiarity = 321;
  f.character.replaceRestoredState(previous);
  expect(f.character.getState().relationship.friendship).toBeGreaterThan(0);
  const historyReset = vi.spyOn(f.lifecycle.history, 'reset');
  f.resume.mockImplementation(() => {
    expect(f.character.getState().relationship.friendship).toBe(0);
    expect(historyReset).toHaveBeenCalledOnce(); expect(f.resetCommitted).toHaveBeenCalledOnce();
  });
  expect(await f.lifecycle.reset()).toEqual({ ok: false, code: 'io_error' });
  expect(f.storage.clear.clearUserMemory).toHaveBeenCalledWith({ generation: 1 });
  expect(f.lifecycle.getStatus()).toEqual({ mode: 'volatile', reason: 'io_error' });
  expect(f.storage.abort).toHaveBeenCalledOnce(); expect(f.resume).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(5000); await f.lifecycle.shutdown();
  expect(f.storage.character.save).not.toHaveBeenCalled();
});
it.each(['conflict', 'io_error'] as const)('preserves runtime on database %s even when summary deletion also fails', async code => {
  const summary = { invalidate: vi.fn(), reset: vi.fn(async () => ({ ok: false as const, code: 'unavailable' as const })), dispose: vi.fn() };
  const f = fixture(summary); await f.lifecycle.initialize();
  const previous = f.character.getState(); previous.relationship.friendship = 321; previous.relationship.familiarity = 321;
  f.character.replaceRestoredState(previous);
  const before = f.character.getState(), historyReset = vi.spyOn(f.lifecycle.history, 'reset');
  f.storage.clear.clearUserMemory.mockResolvedValue({ ok: false, code });
  expect(await f.lifecycle.reset()).toEqual({ ok: false, code });
  expect(f.character.getState()).toEqual(before); expect(historyReset).not.toHaveBeenCalled();
  expect(f.resetCommitted).not.toHaveBeenCalled(); expect(f.resume).toHaveBeenCalledOnce();
  expect(f.lifecycle.getStatus().mode).toBe(code === 'conflict' ? 'persistent' : 'volatile');
  await f.lifecycle.shutdown();
});
it('does not clear the database when summary reset finishes after shutdown', async () => {
  const pending = deferred<Awaited<ReturnType<import('../../src/application/ports/summary').ISummaryRuntime['reset']>>>();
  const summary = { invalidate: vi.fn(), reset: vi.fn(() => pending.promise), dispose: vi.fn() };
  const f = fixture(summary); await f.lifecycle.initialize();
  const resetting = f.lifecycle.reset(); expect(summary.reset).toHaveBeenCalledOnce();
  await f.lifecycle.shutdown();
  pending.resolve({ ok: true, value: undefined });
  expect(await resetting).toEqual({ ok: false, code: 'stale' });
  expect(f.storage.clear.clearUserMemory).not.toHaveBeenCalled();
  expect(f.resetCommitted).not.toHaveBeenCalled(); expect(f.resume).not.toHaveBeenCalled();
});
it.each([
  ['interestThread', 'conflict'], ['interestThread', 'io_error'],
] as const)('preserves admission, generation and checkpoint rules for %s mutation with %s', async (repository, code) => {
  const summary = { invalidate: vi.fn(), reset: vi.fn(async () => ({ ok: true as const, value: undefined })), dispose: vi.fn() };
  const f = fixture(summary); await f.lifecycle.initialize();
  const pending = deferred<MemoryResult<never>>();
  const mutate = vi.fn((_command: unknown, _context: MemoryOperationContext) => pending.promise);
  Object.assign(f.storage, { [repository]: { mutate } });
  const admissionToken = {};
  const writing = f.lifecycle.mutateInterestThread({ kind: 'delete', commandId: 'c', expected: { threadId: 't', revision: 1 } }, admissionToken);
  expect(f.lifecycle.currentGeneration()).toBe(1); expect(f.lifecycle.admitInput()).toBe(true);
  expect(summary.invalidate).toHaveBeenCalledOnce(); expect(f.invalidateMemory).toHaveBeenCalledExactlyOnceWith(admissionToken);
  expect(mutate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ commandId: 'c' }), { generation: 1 });
  expect(await f.lifecycle.reset()).toEqual({ ok: false, code: 'unavailable' });
  await vi.advanceTimersByTimeAsync(5000); expect(f.storage.character.save).not.toHaveBeenCalled();
  pending.resolve({ ok: false, code }); expect(await writing).toEqual({ ok: false, code });
  expect(f.lifecycle.isRunning()).toBe(true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(f.storage.character.save).toHaveBeenCalledTimes(code === 'conflict' ? 1 : 0);
  expect(f.lifecycle.getStatus().mode).toBe(code === 'conflict' ? 'persistent' : 'volatile');
  await f.lifecycle.shutdown();
});
it('cannot claim clearing a volatile unavailable database', async () => {
  const f = fixture(); f.lifecycle.admitInput(); expect(await f.lifecycle.reset()).toEqual({ ok: false, code: 'unavailable' }); expect(f.storage.clear.clearUserMemory).not.toHaveBeenCalled(); await f.lifecycle.shutdown();
});
it('ignores failed old checkpoints after successful reset', async () => {
  const f = fixture(); await f.lifecycle.initialize(); const pending = deferred<MemoryResult<void>>(); f.storage.character.save.mockReturnValueOnce(pending.promise);
  const writing = f.lifecycle.checkpoint(); await f.lifecycle.reset(); pending.resolve({ ok: false, code: 'io_error' }); await writing;
  expect(f.lifecycle.getStatus().mode).toBe('persistent'); await f.lifecycle.shutdown();
});
it('bounds shutdown even when storage never acknowledges a checkpoint', async () => {
  const f = fixture(); await f.lifecycle.initialize(); f.storage.character.save.mockReturnValue(new Promise(() => {}));
  const stopping = f.lifecycle.shutdown(); await vi.advanceTimersByTimeAsync(7000); await stopping; expect(f.storage.abort).toHaveBeenCalledTimes(1); expect(f.lifecycle.admitInput()).toBe(false);
});
it('explicit trusted facts preserve their source and return stale after a reset', async () => {
  const f = fixture(); await f.lifecycle.initialize(); const fact = { id: 'fact', factKey: 'name', factValue: 'Ира', confidence: 1, sourceMessageId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  expect(await f.lifecycle.upsertFact(fact)).toEqual({ ok: true, value: fact }); expect(f.storage.facts.upsert).toHaveBeenCalledWith(fact, { generation: 0 });
  expect(await f.lifecycle.removeFact('name')).toEqual({ ok: true, value: undefined }); await f.lifecycle.shutdown();
});
it.each([false, true])('startup topic maintenance closes expiry before admission, first input cancels pending startup: %s', async abandon => {
  const pending = deferred<Awaited<ReturnType<NonNullable<MemoryRepositories['interestThread']>['read']>>>();
  const topic = { read: vi.fn(() => pending.promise), mutate: vi.fn<NonNullable<MemoryRepositories['interestThread']>['mutate']>(async command => ({ ok: true, value: { commandId: command.commandId, ref: { threadId: 't', revision: 2 }, outcome: 'closed' } })), claim: vi.fn(), captureReply: vi.fn() };
  const f = fixture(); Object.assign(f.storage, { interestThread: topic }); const initialization = f.lifecycle.initialize();
  for (let i = 0; i < 30; i++) await Promise.resolve();
  expect(topic.read).toHaveBeenCalledTimes(1); expect(f.start).not.toHaveBeenCalled();
  if (abandon) expect(f.lifecycle.admitInput()).toBe(true);
  pending.resolve({ ok: true, value: { thread: { ref: { threadId: 't', revision: 1 }, state: 'unanswered', text: 'quote', source: { userMessageId: 'u', assistantMessageId: 'a' }, statedAt: '2026-09-01T00:00:00.000Z', confirmedAt: '2026-09-01T00:00:00.000Z', eligibleAt: '2026-09-02T00:00:00.000Z', expiresAt: '2026-09-08T00:00:00.000Z', attempt: null }, sourceValid: true } });
  await initialization;
  if (abandon) { expect(topic.mutate).not.toHaveBeenCalled(); expect(f.lifecycle.getStatus().mode).toBe('volatile'); } else { expect(topic.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'close', reason: 'expired' }), { generation: 1 }); expect(f.lifecycle.currentGeneration()).toBe(1); }
  expect(f.start).toHaveBeenCalledTimes(1); await f.lifecycle.shutdown();
});

it.each([false, true])('legacy restore remains dirty until acknowledged checkpoint; busy failure retries: %s', async fail => {
  const f = fixture(); const { ownBookInterestSources: _book, cardRevision: _revision, ownHabitMemory: _habit, relationshipRepair: _repair, ownGameInterestSources: _sources, ...state } = projectCharacterMemory(f.character.getState(), new Date().toISOString()).state;
  const legacy = { snapshotVersion: 1, updatedAt: new Date().toISOString(), state: { ...state, relationship: projectRelationship(f.character.getState().relationship), presetId: 'shyDreamGirl', currentAxes: { openness: 0.55, extraversion: 0.28, agreeableness: 0.86, sensitivity: 0.88, playfulness: 0.42, boldness: 0.18, independence: 0.58 } } };
  f.storage.character.load.mockResolvedValue({ ok: true, value: legacy });
  await f.lifecycle.initialize(); expect(f.storage.character.save).not.toHaveBeenCalled();
  if (fail) f.storage.character.save.mockResolvedValueOnce({ ok: false, code: 'busy' });
  await f.lifecycle.checkpoint(); expect(f.storage.character.save).toHaveBeenCalledTimes(1);
  expect(f.storage.character.save.mock.calls[0]![0]).toMatchObject({ snapshotVersion: 6, state: { presetId: 'curiousStubbornGirl', cardRevision: 3 } });
  await f.lifecycle.checkpoint(); expect(f.storage.character.save).toHaveBeenCalledTimes(fail ? 2 : 1);
  await f.lifecycle.checkpoint(); expect(f.storage.character.save).toHaveBeenCalledTimes(fail ? 2 : 1);
  await f.lifecycle.shutdown();
});

it('failed migration save leaves the source v1 available for a clean restart', async () => {
  const f = fixture(); const { ownBookInterestSources: _book, cardRevision: _revision, ownHabitMemory: _habit, relationshipRepair: _repair, ownGameInterestSources: _sources, ...state } = projectCharacterMemory(f.character.getState(), new Date().toISOString()).state;
  const source = { snapshotVersion: 1, updatedAt: new Date().toISOString(), state: { ...state, relationship: projectRelationship(f.character.getState().relationship), presetId: 'shyDreamGirl', currentAxes: { openness: 0.55, extraversion: 0.28, agreeableness: 0.86, sensitivity: 0.88, playfulness: 0.42, boldness: 0.18, independence: 0.58 } } };
  const frozen = structuredClone(source);
  f.storage.character.load.mockResolvedValue({ ok: true, value: source });
  f.storage.character.save.mockResolvedValueOnce({ ok: false, code: 'io_error' });
  await f.lifecycle.initialize(); await f.lifecycle.checkpoint();
  expect(f.lifecycle.getStatus()).toEqual({ mode: 'volatile', reason: 'io_error' });
  expect(source).toEqual(frozen); await f.lifecycle.shutdown();
  const restarted = fixture(); restarted.storage.character.load.mockResolvedValue({ ok: true, value: source });
  await restarted.lifecycle.initialize(); await restarted.lifecycle.checkpoint();
  expect(restarted.storage.character.save).toHaveBeenCalledTimes(1);
  expect(restarted.storage.character.save.mock.calls[0]![0]).toMatchObject({ snapshotVersion: 6 });
  await restarted.lifecycle.shutdown();
});

it.each([false, true])('revision 2 restore stays dirty until revision 3 checkpoint is acknowledged: %s', async fail => {
  const f = fixture(); const saved = f.character.getState(); saved.personality.axes.boldness.current = 0.8;
  const projected = projectCharacterMemory(saved, new Date().toISOString());
  const { ownBookInterestSources: _book, ownHabitMemory: _habit, relationshipRepair: _repair, ownGameInterestSources: _sources, ...v2State } = projected.state;
  const source = { ...projected, snapshotVersion: 2, state: { ...v2State, relationship: projectRelationship(saved.relationship), cardRevision: 2 } };
  const before = structuredClone(source);
  f.storage.character.load.mockResolvedValue({ ok: true, value: source });
  await f.lifecycle.initialize();
  expect(f.character.getState().personality.axes.boldness.current).toBe(0.8);
  expect(f.storage.character.save).not.toHaveBeenCalled();
  if (fail) f.storage.character.save.mockResolvedValueOnce({ ok: false, code: 'busy' });
  await f.lifecycle.checkpoint();
  expect(f.storage.character.save).toHaveBeenCalledTimes(1);
  expect(f.storage.character.save.mock.calls[0]![0]).toMatchObject({ snapshotVersion: 6, state: { cardRevision: 3 } });
  await f.lifecycle.checkpoint();
  expect(f.storage.character.save).toHaveBeenCalledTimes(fail ? 2 : 1);
  await f.lifecycle.checkpoint();
  expect(f.storage.character.save).toHaveBeenCalledTimes(fail ? 2 : 1);
  expect(source).toEqual(before);
  await f.lifecycle.shutdown();
});

it('reads all five public facts despite extra local preferences and returns no storage identities', async () => {
  const f = fixture(); await f.lifecycle.initialize();
  const entries = [['user.cursor_game', 'like'], ['user.display_name', 'Анна'], ['user.explore', 'like'], ['user.favorite_topic', 'music'], ['user.preferred_address', 'Аня'], ['user.reply_style', 'brief'], ['user.social_bid', 'dislike']];
  f.storage.facts.list.mockResolvedValue({ ok: true, value: entries.map(([factKey, factValue]) => ({ id: factKey!, factKey: factKey!, factValue: factValue!, confidence: 1, sourceMessageId: 'secret', createdAt: 'now', updatedAt: 'now' })) });
  expect(await f.lifecycle.readFacts()).toEqual({ ok: true, value: entries.filter(([key]) => key !== 'user.explore' && key !== 'user.social_bid').map(([key, value]) => ({ key, value })) });
  expect(f.storage.facts.list).toHaveBeenLastCalledWith(100, { generation: 0 }); await f.lifecycle.shutdown();
});
it('discards a late facts read across reset and never treats storage failure as empty success', async () => {
  const f = fixture(); await f.lifecycle.initialize(); const pending = deferred<MemoryResult<readonly import('../../src/application/ports/memory-repository.interface').UserFact[]>>();
  f.storage.facts.list.mockReturnValueOnce(pending.promise); const reading = f.lifecycle.readFacts(); await f.lifecycle.reset();
  pending.resolve({ ok: true, value: [] }); expect(await reading).toEqual({ ok: false, code: 'stale' });
  f.storage.facts.list.mockResolvedValue({ ok: false, code: 'io_error' }); expect(await f.lifecycle.readFacts()).toEqual({ ok: false, code: 'io_error' }); await f.lifecycle.shutdown();
});
it('does not read initializing or volatile storage and rejects invalid public values', async () => {
  const f = fixture();
  expect(await f.lifecycle.readFacts()).toEqual({ ok: false, code: 'unavailable' }); expect(f.storage.facts.list).not.toHaveBeenCalled();
  await f.lifecycle.initialize();
  f.storage.facts.list.mockResolvedValue({ ok: true, value: [{ id: 'private', factKey: 'user.reply_style', factValue: 'invented', confidence: 1, sourceMessageId: null, createdAt: 'now', updatedAt: 'now' }] });
  expect(await f.lifecycle.readFacts()).toEqual({ ok: false, code: 'invalid_data' });
  f.lifecycle.failure('corrupt'); f.storage.facts.list.mockClear();
  expect(await f.lifecycle.readFacts()).toEqual({ ok: false, code: 'unavailable' }); expect(f.storage.facts.list).not.toHaveBeenCalled(); await f.lifecycle.shutdown();
});
it('rejects a read finishing during reset before the durable reset settles', async () => {
  const f = fixture(); await f.lifecycle.initialize();
  const reading = deferred<MemoryResult<readonly import('../../src/application/ports/memory-repository.interface').UserFact[]>>();
  const deleting = deferred<MemoryResult<void>>();
  f.storage.facts.list.mockReturnValue(reading.promise); f.storage.clear.clearUserMemory.mockReturnValue(deleting.promise);
  const pendingRead = f.lifecycle.readFacts(), pendingReset = f.lifecycle.reset();
  reading.resolve({ ok: true, value: [] }); expect(await pendingRead).toEqual({ ok: false, code: 'stale' });
  expect(await f.lifecycle.readFacts()).toEqual({ ok: false, code: 'unavailable' });
  deleting.resolve({ ok: true, value: undefined }); await pendingReset; await f.lifecycle.shutdown();
});

it('starts capture drain before pause and bounds it by the existing shutdown grace', async () => {
  const pending = deferred<void>(); const capture = vi.fn(() => pending.promise);
  const f = fixture(undefined, capture); await f.lifecycle.initialize();
  capture.mockImplementation(() => { expect(f.lifecycle.context()).toEqual({ generation: 0 }); expect(f.pause).not.toHaveBeenCalled(); return pending.promise; });
  const stopping = f.lifecycle.shutdown(); expect(capture).toHaveBeenCalledOnce(); expect(f.pause).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(6999); expect(f.storage.abort).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1); await stopping; expect(f.storage.abort).toHaveBeenCalledOnce();
  expect(f.storage.close).not.toHaveBeenCalled(); pending.resolve();
});
