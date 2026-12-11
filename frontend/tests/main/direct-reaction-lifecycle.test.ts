import { describe, expect, it } from 'vitest';
import { createCharacterAutonomySnapshot } from '../../src/domain/character/autonomy-character-engine';
import { scenario } from './autonomy-scenario-fixture';

describe('direct reactions without autonomy or Skin completion', () => {
  it('finishes a direct reaction on the Brain clock', () => {
    const f = scenario();
    f.main.setEnabled(false);
    f.main.handleCharacterInteraction('click');
    expect(f.main.getVisualEpisode().intent.kind).toBe('happy_reaction');
    f.advance(3000);
    expect(f.main.getVisualEpisode().intent.kind).toBe('idle_blink');
    f.main.dispose();
  });

  it('gives a repeated click its own deadline and cancels it on drag', () => {
    const f = scenario();
    f.main.setEnabled(false);
    f.main.handleClick();
    f.advance(2999);
    f.main.handleClick();
    f.advance(1);
    expect(f.main.getVisualEpisode().intent.kind).toBe('happy_reaction');
    f.main.handleMotionEvent({ type: 'drag_started', atMs: f.now() });
    f.advance(3000);
    expect(f.main.getVisualEpisode().intent.kind).toBe('dragged');
    f.main.dispose();
  });

  it('finishes waking without a new autonomous opportunity', () => {
    const f = scenario();
    f.main.setEnabled(false);
    f.main.requestSleepWake({ action: 'sleep' });
    f.main.requestSleepWake({ action: 'wake' });
    expect(f.main.getVisualEpisode().intent.kind).toBe('wake_up');
    f.advance(1500);
    expect(f.main.getVisualEpisode().intent.kind).toBe('idle_blink');
    f.main.dispose();
  });

  it.each([['soft_landing', 'land'], ['stumble', 'stumble']] as const)(
    'finishes %s with autonomy disabled', (outcome, kind) => {
      const f = scenario();
      f.main.setEnabled(false);
      f.main.handleMotionEvent({ type: 'landed', outcome, impactSeverity: 10 });
      f.advance(799);
      expect(f.main.getVisualEpisode().intent.kind).toBe(kind);
      f.advance(1);
      expect(f.main.getVisualEpisode().intent.kind).toBe('settle');
      f.main.dispose();
    }
  );

  it('keeps the original crash deadline when recovery starts on a late tick', () => {
    const f = scenario({ energy: 15 });
    f.main.setEnabled(false);
    f.main.handleMotionEvent({ type: 'landed', outcome: 'crash_landing', impactSeverity: 1000 });
    f.advance(1199);
    expect(f.main.getVisualEpisode().intent.kind).toBe('crash_landing');
    const state = f.character.getState();
    f.character.replaceRestoredState({ ...state, needs: { ...state.needs, energy: 80 } });
    expect(createCharacterAutonomySnapshot(f.character.getState()).synthesizedTone).not.toBe('sleepy');
    f.advance(301);
    const recovery = f.main.getVisualEpisode();
    expect(recovery.intent).toMatchObject({ kind: 'recover', priority: 'high', loop: 'none',
      emotionalTone: 'sleepy', expressionHint: 'sleepy' });
    f.advance(99);
    expect(f.main.getVisualEpisode()).toEqual(recovery);
    f.advance(1);
    expect(f.main.getVisualEpisode().intent.kind).toBe('settle');
    f.main.dispose();
  });

  it('skips expired recovery and does not replay a landed event after settling', () => {
    const f = scenario();
    f.main.setEnabled(false);
    const landed = { type: 'landed', outcome: 'crash_landing', impactSeverity: 1000 } as const;
    f.main.handleMotionEvent(landed);
    const crash = f.main.getVisualEpisode();
    f.advance(200);
    f.main.handleMotionEvent(landed);
    expect(f.main.getVisualEpisode()).toEqual(crash);
    f.advance(1500);
    const settled = f.main.getVisualEpisode();
    expect(settled.intent.kind).toBe('settle');
    expect(settled.sequence).toBe(crash.sequence + 1);
    f.main.handleMotionEvent(landed);
    expect(f.main.getVisualEpisode()).toEqual(settled);
    f.main.dispose();
  });

  it('accepts touch during landing and replaces the reaction only on a new drag or fall', () => {
    const f = scenario();
    f.main.setEnabled(false);
    f.main.handleMotionEvent({ type: 'landed', outcome: 'stumble', impactSeverity: 500 });
    const stumble = f.main.getVisualEpisode();
    expect(f.main.handleClick()).toBe(true);
    expect(f.main.handleCharacterInteraction('pet')).toBe(true);
    expect(f.main.handleCharacterInteraction('think')).toBe(false);
    expect(f.main.getActivityTimeline()).toBeNull();
    expect(f.main.getVisualEpisode()).toEqual(stumble);
    f.main.handleMotionEvent({ type: 'drag_started', atMs: f.now() });
    expect(f.main.getVisualEpisode().intent.kind).toBe('dragged');
    f.main.handleMotionEvent({ type: 'landed', outcome: 'soft_landing', impactSeverity: 0 });
    expect(f.main.getVisualEpisode().intent.kind).toBe('land');
    f.main.handleMotionEvent({ type: 'airborne_started', cause: 'throw_release', atMs: f.now() });
    f.advance(1600);
    expect(f.main.getVisualEpisode().intent.kind).toBe('fall');
    f.main.handleMotionEvent({ type: 'landed', outcome: 'stumble', impactSeverity: 500 });
    expect(f.main.getVisualEpisode().intent.kind).toBe('stumble');
    f.main.dispose();
  });
});
