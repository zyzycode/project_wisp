import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrainStateDTO, WispApiBridge } from '../../src/shared/ipc-contracts';
import type { DebugAnimationSelection } from '../../src/renderer/render-engine/animation-preview';
interface VoiceControlsClient {
  enable(): Promise<void>;
  disable(): void;
}

interface VoiceCapture {
  cancel(): void;
}

interface ContextMenuProps {
  readonly onToggleSleep: () => void;
  readonly onClose: () => void;
  readonly isOpen: boolean;
  readonly previewContent?: React.ReactNode;
}
interface AnimationPreviewControlsProps {
  readonly onSelectBody: (key: string | null) => void;
  readonly onSelectFace: (key: string | null) => void;
  readonly onToggleLoop: () => void;
}

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(() => true),
  completeCurrentState: vi.fn(() => true),
  synchronizeTerminalState: vi.fn(() => true),
  unsubscribeBrain: vi.fn(),
  onToggleSleep: undefined as (() => void) | undefined,
  brainListener: undefined as ((state: BrainStateDTO) => void) | undefined,
  animationCompleted: undefined as ((_event: unknown, episodeId: string | undefined) => void) | undefined,
  animationRejected: undefined as ((episodeId: string | undefined) => void) | undefined,
  cursorObserved: undefined as ((position: { readonly x: number; readonly y: number }) => void) | undefined,
  gazeEnabled: undefined as boolean | undefined,
  animationState: 'idle',
  click: undefined as (() => void) | undefined,
  speechText: null as string | null,
  visualAgeMs: undefined as number | undefined,
  menu: undefined as ContextMenuProps | undefined,
  previewControls: undefined as AnimationPreviewControlsProps | undefined,
  preview: undefined as DebugAnimationSelection | undefined,
  sendDialogue: vi.fn(),
  voiceClient: undefined as VoiceControlsClient | undefined,
  dialogueCue: undefined as 'listening' | 'waiting' | undefined,
  startCapture: vi.fn<() => Promise<VoiceCapture>>(),
}));

vi.mock('../../src/renderer/components/Character/CharacterRenderer', () => ({
  CharacterRenderer: (props: {
    readonly onClick?: () => void;
    readonly onAnimationCompleted?: (_event: unknown, episodeId: string | undefined) => void;
    readonly onAnimationRejected?: (episodeId: string | undefined) => void;
    readonly onCursorObserved?: (position: { readonly x: number; readonly y: number }) => void;
    readonly gazeEnabled?: boolean;
    readonly visualState?: { readonly visualAgeMs: number };
    readonly debugAnimationSelection?: DebugAnimationSelection;
    readonly dialogueCue?: 'listening' | 'waiting';
  }) => {
    mocks.click = props.onClick;
    mocks.animationCompleted = props.onAnimationCompleted;
    mocks.animationRejected = props.onAnimationRejected;
    mocks.cursorObserved = props.onCursorObserved;
    mocks.gazeEnabled = props.gazeEnabled;
    mocks.visualAgeMs = props.visualState?.visualAgeMs;
    mocks.preview = props.debugAnimationSelection;
    mocks.dialogueCue = props.dialogueCue;
    return React.createElement('div', { 'data-testid': 'character' });
  },
}));
vi.mock('../../src/renderer/components/Interaction/ContextMenu', () => ({
  ContextMenu: (props: ContextMenuProps) => {
    mocks.menu = props;
    mocks.onToggleSleep = props.onToggleSleep;
    return props.previewContent;
  },
}));
vi.mock('../../src/renderer/components/Interaction/AnimationPreviewControls', () => ({
  AnimationPreviewControls: (props: AnimationPreviewControlsProps) => { mocks.previewControls = props; return null; },
}));
vi.mock('../../src/renderer/components/Chat/SpeechBubble', () => ({ SpeechBubble: (props: { message: { text: string } | null }) => { mocks.speechText = props.message?.text ?? null; return null; } }));
vi.mock('../../src/renderer/components/Chat/ChatInput', () => ({ ChatInput: () => null }));
vi.mock('../../src/renderer/components/Chat/VoiceInputControls', () => ({
  VoiceInputControls: (props: { readonly client: VoiceControlsClient }) => {
    mocks.voiceClient = props.client;
    return null;
  },
}));
vi.mock('../../src/renderer/continuous-voice-capture', () => ({ startContinuousVoiceCapture: mocks.startCapture }));
vi.mock('../../src/renderer/components/Debug', () => ({ DebugHUD: () => null }));
vi.mock('../../src/renderer/hooks/useAnimationStateMachine', () => ({
  useAnimationStateMachine: () => ({
    state: mocks.animationState,
    expression: 'idle',
    dispatch: mocks.dispatch,
    completeCurrentState: mocks.completeCurrentState,
    synchronizeTerminalState: mocks.synchronizeTerminalState,
  }),
}));
vi.mock('../../src/renderer/hooks/useDialogueLoop', () => ({
  useDialogueLoop: ({ snapshot }: { readonly snapshot: BrainStateDTO | null }) => ({
    handleSendMessage: mocks.sendDialogue,
    canSubmit: snapshot?.dialogue.canSubmit ?? false,
    isThinking: snapshot?.dialogue.turn.phase === 'thinking',
  }),
}));
vi.mock('../../src/renderer/pet-main-bridge', () => ({
  BrainStateRevisionGate: class { public accept(state: BrainStateDTO) { return state; } },
  postBodyEvent: (
    api: Pick<WispApiBridge, 'postBodyEvent'>,
    event: Parameters<WispApiBridge['postBodyEvent']>[0]
  ) => api.postBodyEvent(event),
  requestCharacterSleepWake: (
    api: Pick<WispApiBridge, 'requestSleepWake'>,
    action: 'sleep' | 'wake'
  ) => api.requestSleepWake({ action }),
  subscribeToBrainState: (
    api: WispApiBridge,
    listener: Parameters<WispApiBridge['onBrainState']>[0]
  ) => api.onBrainState(listener),
  toAnimationIntent: (visual: BrainStateDTO['visualIntent']) => ({
    ...visual,
    requestedBy: 'brain',
  }),
}));

class MiniNode {
  public readonly childNodes: MiniNode[] = [];
  public parentNode: MiniNode | null = null;
  public ownerDocument: MiniDocument;
  public readonly style: Record<string, string | ((name: string, value: string) => void)> = {
    setProperty: (name, value) => { this.style[name] = value; },
  };
  public textContent = '';
  public nodeValue: string | null = null;
  public namespaceURI = 'http://www.w3.org/1999/xhtml';
  public readonly attributes = new Map<string, string>();

  public constructor(
    public readonly nodeType: number,
    public readonly nodeName: string,
    ownerDocument?: MiniDocument
  ) {
    this.ownerDocument = ownerDocument ?? (this as unknown as MiniDocument);
  }

  public get tagName(): string { return this.nodeName; }
  public get firstChild(): MiniNode | null { return this.childNodes[0] ?? null; }
  public get lastChild(): MiniNode | null { return this.childNodes.at(-1) ?? null; }
  public appendChild(child: MiniNode): MiniNode {
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  public insertBefore(child: MiniNode, before: MiniNode | null): MiniNode {
    child.parentNode = this;
    const index = before === null ? -1 : this.childNodes.indexOf(before);
    if (index < 0) this.childNodes.push(child);
    else this.childNodes.splice(index, 0, child);
    return child;
  }
  public removeChild(child: MiniNode): MiniNode {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  public setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  public removeAttribute(name: string): void { this.attributes.delete(name); }
  public addEventListener(): void {}
  public removeEventListener(): void {}
}

class MiniDocument extends MiniNode {
  public readonly documentElement: MiniNode;
  public readonly body: MiniNode;
  public activeElement: MiniNode | null = null;
  public defaultView: Record<string, unknown> | null = null;

  public constructor() {
    super(9, '#document');
    this.documentElement = this.createElement('html');
    this.body = this.createElement('body');
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }
  public createElement(tag: string): MiniNode { return new MiniNode(1, tag.toUpperCase(), this); }
  public createElementNS(_namespace: string, tag: string): MiniNode { return this.createElement(tag); }
  public createTextNode(text: string): MiniNode {
    const node = new MiniNode(3, '#text', this);
    node.nodeValue = text;
    return node;
  }
  public createComment(text: string): MiniNode {
    const node = new MiniNode(8, '#comment', this);
    node.nodeValue = text;
    return node;
  }
}

function brainState(
  revision: number,
  episodeId: string,
  kind: BrainStateDTO['visualIntent']['kind'],
  phase: BrainStateDTO['motion']['phase'] = 'grounded'
): BrainStateDTO {
  return {
    autonomy: { quiet: false }, cursorGame: null,
    dialogue: { conversationId: 'conversation-1', canSubmit: true, turn: { phase: 'idle' } },
    streamId: 'stream-1',
    revision,
    sampledAtMs: revision * 10,
    character: {
      needs: { energy: 80, attention: 30, play: 40, comfort: 50, boredom: 10 },
      synthesizedTone: 'neutral',
    },
    activity: null,
    motion: {
      phase,
      rootScreenPosition: { x: 300, y: phase === 'airborne' ? 290 : 300 },
      velocityPxPerSec: { x: 0, y: phase === 'airborne' ? -100 : 0 },
      positionAuthority: phase === 'grounded' ? 'voluntary' : 'forced',
    },
    visualIntent: {
      episodeId,
      episodeSequence: Number(episodeId.split('-').at(-1)) || revision,
      episodeStartedAtMs: revision * 10,
      kind,
      category: kind === 'sleep_start' ? 'sleep' : kind === 'fall' ? 'movement' : 'transition',
      priority: 'high',
      interrupt: 'limited',
      loop: kind === 'fall' ? 'until_replaced' : 'none',
      emotionalTone: 'neutral',
    },
  };
}

describe('Renderer: autonomy ownership', () => {
  const runtimeGlobals = globalThis as unknown as Record<string, unknown>;
  let previousWindow: unknown;
  let previousDocument: unknown;
  let testWindow: Record<string, unknown>;
  let testDocument: MiniDocument;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.animationState = 'idle';
    mocks.brainListener = undefined;
    mocks.animationCompleted = undefined;
    mocks.animationRejected = undefined;
    mocks.cursorObserved = undefined;
    mocks.gazeEnabled = undefined;
    mocks.dispatch.mockClear();
    mocks.completeCurrentState.mockClear();
    mocks.synchronizeTerminalState.mockClear();
    mocks.unsubscribeBrain.mockClear();
    previousWindow = runtimeGlobals.window;
    previousDocument = runtimeGlobals.document;
    testDocument = new MiniDocument();
    testWindow = {
      document: testDocument,
      event: undefined,
      Node: MiniNode,
      HTMLElement: MiniNode,
      HTMLIFrameElement: class {},
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getSelection: () => null,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      requestAnimationFrame: (callback: (time: number) => void) =>
        setTimeout(() => callback(performance.now()), 16),
      cancelAnimationFrame: clearTimeout,
    };
    testDocument.defaultView = testWindow;
    Object.assign(globalThis, {
      window: testWindow,
      document: testDocument,
      Node: MiniNode,
      HTMLElement: MiniNode,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.assign(globalThis, { window: previousWindow, document: previousDocument });
  });

  it('consumes Brain episodes without Renderer lifecycle feedback or autonomy cadence', async () => {
    const api = {
      debugEnabled: false,
      onBrainState: vi.fn((listener: (state: BrainStateDTO) => void) => {
        mocks.brainListener = listener;
        return mocks.unsubscribeBrain;
      }),
      postBodyEvent: vi.fn(async () => undefined),
      setIgnoreMouseEvents: vi.fn(async () => undefined),
      getPosition: vi.fn(async () => ({ x: 300, y: 300 })),
      updatePosition: vi.fn(async (position) => position),
      setAutonomyEnabled: vi.fn(async () => undefined),
      requestSleepWake: vi.fn(async () => undefined),
    } as unknown as WispApiBridge;
    Object.assign(testWindow, { wispAPI: api });
    const desktopPetPath = '../../src/renderer/components/DesktopPet';
    const { DesktopPet } = await import(desktopPetPath) as {
      DesktopPet: React.ComponentType;
    };
    const container = testDocument.createElement('div') as unknown as Parameters<typeof createRoot>[0];
    const root = createRoot(container);

    await act(async () => root.render(React.createElement(DesktopPet)));

    await act(async () => mocks.brainListener?.(brainState(1, 'episode-idle', 'idle_blink')));
    await act(async () => mocks.click?.());
    expect(api.postBodyEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'interaction', interaction: 'click' }));
    expect(mocks.speechText).toBeNull();
    expect(mocks.gazeEnabled).toBe(true);
    await act(async () => mocks.previewControls?.onSelectBody('body_sit'));
    expect(mocks.preview?.bodyKey).toBe('body_sit');
    expect(mocks.menu?.isOpen).toBe(true);
    expect(api.postBodyEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'menu_visibility_changed', expanded: true,
    }));
    const firstToken = mocks.preview?.replayToken;
    await act(async () => mocks.previewControls?.onSelectBody('body_sit'));
    expect(mocks.preview?.replayToken).not.toBe(firstToken);
    await act(async () => mocks.previewControls?.onSelectFace('face_happy'));
    expect(mocks.preview?.faceKey).toBe('face_happy');
    await act(async () => mocks.previewControls?.onToggleLoop());
    expect(mocks.preview?.loop).toBe(false);
    await act(async () => mocks.brainListener?.(brainState(2, 'updated-brain', 'walk')));
    expect(mocks.preview?.bodyKey).toBe('body_sit');
    await act(async () => mocks.menu?.onClose());
    expect(mocks.preview).toBeUndefined();
    expect(api.postBodyEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'menu_visibility_changed', expanded: false,
    }));
    vi.mocked(api.postBodyEvent).mockClear();
    await act(async () => mocks.cursorObserved?.({ x: 450, y: 320 }));
    expect(api.postBodyEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'cursor_observed',
      screenPosition: { x: 450, y: 320 },
    }));
    vi.mocked(api.postBodyEvent).mockClear();

    await act(async () => mocks.onToggleSleep?.());
    expect(api.requestSleepWake).toHaveBeenCalledWith({ action: 'sleep' });
    expect(mocks.dispatch).not.toHaveBeenCalledWith('START_SLEEP', true, true);

    const sleeping = brainState(1, 'episode-1', 'sleep_start');
    await act(async () => mocks.brainListener?.({
      ...sleeping,
      visualIntent: { ...sleeping.visualIntent, episodeStartedAtMs: 2 },
    }));
    expect(mocks.dispatch).toHaveBeenCalledWith('START_SLEEP', true, false);
    expect(mocks.visualAgeMs).toBe(8);
    mocks.dispatch.mockClear();
    const sleepingUpdate = brainState(2, 'episode-1', 'sleep_start');
    await act(async () => mocks.brainListener?.({
      ...sleepingUpdate,
      visualIntent: { ...sleepingUpdate.visualIntent, episodeStartedAtMs: 2 },
    }));
    expect(mocks.dispatch).not.toHaveBeenCalled();

    await act(async () => mocks.animationCompleted?.({}, 'episode-1'));
    expect(mocks.completeCurrentState).toHaveBeenCalledOnce();
    expect(api.postBodyEvent).not.toHaveBeenCalled();

    await act(async () => mocks.brainListener?.(brainState(3, 'episode-2', 'wake_up')));
    expect(mocks.dispatch).toHaveBeenCalledWith('WAKE_UP', true, false);
    const completedCount = mocks.completeCurrentState.mock.calls.length;
    await act(async () => mocks.animationCompleted?.({}, 'episode-1'));
    expect(mocks.completeCurrentState).toHaveBeenCalledTimes(completedCount);

    await act(async () => mocks.brainListener?.(brainState(4, 'episode-3', 'fall', 'airborne')));
    expect(mocks.dispatch).toHaveBeenCalledWith('FALL', true, false);
    await act(async () => mocks.brainListener?.(brainState(5, 'episode-4', 'land')));
    expect(mocks.dispatch).toHaveBeenCalledWith('LAND', true, false);
    await act(async () => mocks.animationRejected?.('episode-4'));
    expect(api.postBodyEvent).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(60_000));
    expect(api.getPosition).not.toHaveBeenCalled();
    expect(api.updatePosition).not.toHaveBeenCalled();
    expect(api.setAutonomyEnabled).not.toHaveBeenCalled();

    await act(async () => root.unmount());
    expect(mocks.unsubscribeBrain).toHaveBeenCalledOnce();
    expect(api.postBodyEvent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('distinguishes actual voice capture from dialogue waiting without replacing forced motion', async () => {
    const api = {
      debugEnabled: false,
      onBrainState: (listener: (state: BrainStateDTO) => void) => {
        mocks.brainListener = listener;
        return mocks.unsubscribeBrain;
      },
      setIgnoreMouseEvents: vi.fn(async () => undefined),
      postBodyEvent: vi.fn(async () => undefined),
      voiceInput: {
        readStatus: vi.fn(async () => ({ ok: true, value: { state: 'ready' } })),
        enable: vi.fn(async () => ({ ok: true, value: null })),
        disable: vi.fn(async () => ({ ok: true, value: null })),
        onDisabled: vi.fn(() => () => undefined),
      },
    };
    Object.assign(testWindow, { wispAPI: api });
    const desktopPetPath = '../../src/renderer/components/DesktopPet';
    const { DesktopPet } = await import(desktopPetPath) as { DesktopPet: React.ComponentType };
    const container = testDocument.createElement('div');
    const root = createRoot(container as unknown as Parameters<typeof createRoot>[0]);
    const cue = () => mocks.dialogueCue;
    const send = async (revision: number, turn: BrainStateDTO['dialogue']['turn'],
      phase: BrainStateDTO['motion']['phase'] = 'grounded') => {
      const state = brainState(revision, `episode-${revision}`, phase === 'grounded' ? 'idle_blink' : 'fall', phase);
      await act(async () => mocks.brainListener?.({
        ...state,
        visualIntent: { ...state.visualIntent, priority: 'low' },
        dialogue: { ...state.dialogue, canSubmit: turn.phase !== 'thinking', turn },
      }));
    };
    let resolveCapture!: (capture: VoiceCapture) => void;
    const pendingCapture = new Promise<VoiceCapture>(resolve => { resolveCapture = resolve; });
    mocks.startCapture.mockReturnValueOnce(pendingCapture);
    await act(async () => root.render(React.createElement(DesktopPet)));
    await send(1, { phase: 'idle' });
    expect(cue()).toBeUndefined();

    let enabling: Promise<void> | undefined;
    await act(async () => { enabling = mocks.voiceClient?.enable(); });
    expect(mocks.startCapture).toHaveBeenCalledOnce();
    expect(cue()).toBeUndefined();
    await act(async () => {
      resolveCapture({ cancel: vi.fn() });
      await enabling;
    });
    expect(cue()).toBe('listening');
    await send(2, { phase: 'thinking', requestId: 'request-1' });
    expect(cue()).toBe('waiting');
    await send(3, { phase: 'thinking', requestId: 'request-1' }, 'airborne');
    expect(cue()).toBeUndefined();
    await send(4, { phase: 'error', requestId: 'request-1', message: 'Offline' });
    expect(cue()).toBe('listening');
    await act(async () => mocks.voiceClient?.disable());
    expect(cue()).toBeUndefined();
    await send(5, { phase: 'thinking', requestId: 'text-request' });
    expect(cue()).toBe('waiting');
    await send(6, { phase: 'idle' });
    expect(cue()).toBeUndefined();
    await act(async () => root.unmount());
  });
});
