import type { AnimationIntent, AnyAnimationIntentKind } from '../../domain/animation/animation-intent';
import { LANDING_RECOVERY_MS } from '../../domain/behavior/autonomous-behavior';
import { PET_PRESENTATION_LAYOUT } from '../../shared/pet-presentation-layout';
import { withClipPacing } from './clip-pacing';
import {
  DEFAULT_FACE_PIVOT,
  DEFAULT_SPRITE_PIVOT,
  type NormalizedSpriteAnimationDef,
  type NormalizedSpriteManifest,
  type ProceduralBlushDef,
  type RenderBlendMode,
  type ResolvedAnimationClip,
  type ResolvedBodyTrack,
  type ResolvedOverlayTrack,
  type SpriteLayerCategory,
  type SpritePoint,
  type SpriteResolutionContext,
} from './types';

/** Compatibility aliases for manifests without the dedicated artist assets. */
export const TRAVERSAL_SPRITE_FALLBACKS = {
  grab_edge: { key: 'body_climb_wall', frame: 0 },
  jump_travel: { key: 'body_jump', frame: 0 },
  pull_up_edge: { key: 'body_climb_wall', frame: 3 },
} as const;

const DEFAULT_VIEWPORT = PET_PRESENTATION_LAYOUT.spriteViewport;
const ZERO_POINT: SpritePoint = { x: 0, y: 0 };
type AnyAnimationIntent = AnimationIntent<AnyAnimationIntentKind>;

const BODY_KEYS: Readonly<Record<AnyAnimationIntentKind, string>> = {
  book_settle: 'body_sit', book_with_book: 'body_sit', book_finish: 'body_idle',
  grab_edge: 'body_grab_edge',
  jump_travel: 'body_jump_travel',
  pull_up_edge: 'body_pull_up_edge',
  sit_edge_settle: 'body_sit_edge_settle',
  sit_edge_sleep: 'body_sit_edge_sleep',
  cursor_play: 'body_cursor_play',
  walk: 'body_walk',
  idle_blink: 'body_idle',
  settle: 'body_idle',
  thinking_loop: 'body_thinking',
  look_around: 'body_look_around',
  crouch_examine: 'body_crouch_examine',
  edge_peek: 'body_edge_peek',
  surface_touch: 'body_surface_touch',
  talking: 'body_thinking',
  happy_reaction: 'body_petting',
  confused_reaction: 'body_scared',
  spook: 'body_scared',
  wave: 'body_wave',
  celebrate: 'body_celebrate',
  bored: 'body_bored',
  sleep_start: 'body_sleep_trans',
  sleep_loop: 'body_sleep',
  wake_up: 'body_land',
  land: 'body_land',
  dragged: 'body_dragged',
  sit: 'body_sit',
  sit_edge: 'body_sit_edge',
  stand_up: 'body_stand_up',
  lie_down: 'body_lie',
  get_up: 'body_stand_up',
  run: 'body_run',
  jump: 'body_jump',
  fall: 'body_fall',
  crawl: 'body_climb_wall',
  climb_wall: 'body_climb_wall',
  hang_ceiling: 'body_ceiling_hang',
  crash_landing: 'body_crash_splat',
  stumble: 'body_stumble',
  recover: 'body_recover',
};

const LANDING_CLIP_BUDGETS: Partial<Record<AnyAnimationIntentKind, number>> = {
  crash_landing: LANDING_RECOVERY_MS.crashImpact,
  stumble: LANDING_RECOVERY_MS.normal,
  recover: LANDING_RECOVERY_MS.crash - LANDING_RECOVERY_MS.crashImpact,
};

const FACE_KEYS: Readonly<Partial<Record<NonNullable<AnimationIntent['expressionHint']>, string>>> = {
  happy: 'face_happy',
  sleepy: 'face_sleep',
  surprised: 'face_shocked',
  shocked: 'face_shocked',
  curious: 'face_curious',
  thinking: 'face_thinking',
  angry: 'face_angry',
  sad: 'face_sad',
  talking: 'face_talking',
  gaze: 'face_gaze',
  pout: 'face_pout',
  winking: 'face_winking',
  dizzy: 'face_dizzy',
  flirty: 'face_flirty',
};

const EXPRESSION_KEYS: Readonly<Partial<Record<NonNullable<AnimationIntent['expressionHint']>, string>>> = {
  winking: 'expression_wink',
  pout: 'expression_pout',
};

const PROP_CONFIG: Readonly<Record<Exclude<NonNullable<AnimationIntent['propHint']>, 'none'>, {
  readonly key: string;
  readonly id: 'prop_book' | 'prop_pillow' | 'prop_heart' | 'prop_question' | 'prop_sparkle';
  readonly zIndex: number;
  readonly blendMode: RenderBlendMode;
  readonly playbackMode: 'hold' | 'loop';
}>> = {
  book: { key: 'prop_book', id: 'prop_book', zIndex: 40, blendMode: 'normal', playbackMode: 'hold' },
  pillow: { key: 'prop_pillow', id: 'prop_pillow', zIndex: 40, blendMode: 'normal', playbackMode: 'hold' },
  heart: { key: 'prop_heart', id: 'prop_heart', zIndex: 41, blendMode: 'additive', playbackMode: 'hold' },
  question: { key: 'prop_question', id: 'prop_question', zIndex: 42, blendMode: 'normal', playbackMode: 'hold' },
  sparkle: { key: 'prop_sparkle', id: 'prop_sparkle', zIndex: 43, blendMode: 'screen', playbackMode: 'loop' },
};

export interface AssetResolverOptions {
  readonly enableFaceOverlays?: boolean;
  /** Opt-in for separately reviewed layered gaze artwork; production retains the original face. */
  readonly enableContinuousGaze?: boolean;
}

/** Resolves semantic intents to presentation-ready, framework-neutral animation clips. */
export class AssetResolver {
  private readonly enableFaceOverlays: boolean;
  private readonly enableContinuousGaze: boolean;

  constructor(
    private readonly manifest: NormalizedSpriteManifest,
    options: AssetResolverOptions = {}
  ) {
    this.enableFaceOverlays = options.enableFaceOverlays ?? true;
    this.enableContinuousGaze = options.enableContinuousGaze ?? false;
  }

  resolve(intent: AnyAnimationIntent, context: SpriteResolutionContext = {}): ResolvedAnimationClip {
    const body = withClipPacing(this.resolveBody(intent, context),
      intent.loop === 'until_replaced' ? undefined : LANDING_CLIP_BUDGETS[intent.kind] ?? context.phaseDurationMs);
    const fallbackFace = this.resolveFace(intent, body);
    const gaze = this.resolveGazeRig(intent, body);
    const face = gaze?.face ?? fallbackFace;
    const expression = this.resolveExpression(intent);
    const prop = this.resolveProp(intent);
    const rootPivot = DEFAULT_SPRITE_PIVOT;
    const hasBlush = intent.expressionHint === 'blush';

    return {
      key: body.key,
      viewport: DEFAULT_VIEWPORT,
      rootPivot,
      transform: { flipX: false, scale: 1 },
      body: toBodyTrack(body),
      ...(face === undefined ? {} : { face }),
      ...(gaze === undefined ? {} : { pupils: gaze.pupils, gazeFallback: fallbackFace }),
      ...(expression === undefined ? {} : { expression }),
      ...(hasBlush ? { proceduralBlush: createBlush(rootPivot) } : {}),
      ...(prop === undefined ? {} : { props: [prop] }),
    };
  }

  /** Exact-key playback for the Debug HUD inspector; production intent resolution remains unchanged. */
  resolveDebugSelection(bodyKey: string, faceKey?: string): ResolvedAnimationClip {
    const body = selectAnimation(this.manifest.animations[bodyKey], 'body')
      ?? selectAnimation(this.manifest.animations.body_idle, 'body')
      ?? systemBody();
    const faceAnimation = faceKey === undefined || body.faceOverlay?.mode !== 'overlay'
      ? undefined
      : selectAnimation(this.manifest.animations[faceKey], 'face');
    const rootPivot = DEFAULT_SPRITE_PIVOT;
    const face = faceAnimation === undefined
      ? undefined
      : { ...toDebugFullCanvasFaceTrack(faceAnimation, body.pivot ?? DEFAULT_SPRITE_PIVOT),
          canvasSize: body.canvasSize ?? DEFAULT_VIEWPORT };

    return {
      key: faceAnimation === undefined ? body.key : `${body.key}::${faceAnimation.key}`,
      viewport: DEFAULT_VIEWPORT,
      rootPivot,
      transform: { flipX: false, scale: 1 },
      body: toBodyTrack(body),
      ...(face === undefined
        ? {}
        : { face }),
    };
  }

  getAnimationKeys(layer: SpriteLayerCategory): string[] {
    return Object.values(this.manifest.animations)
      .filter((animation) => animation.layer === layer)
      .map((animation) => animation.key)
      .sort((left, right) => left.localeCompare(right));
  }

  private resolveBody(intent: AnyAnimationIntent, context: SpriteResolutionContext): NormalizedSpriteAnimationDef {
    const gameKey = context.cursorGameReaction === 'caught' && intent.kind === 'happy_reaction' ? 'body_cursor_caught'
      : (context.cursorGameReaction === 'missed' || context.cursorGameReaction === 'lost_target')
        && intent.kind === 'confused_reaction' ? 'body_cursor_missed' : undefined;
    const gameBody = gameKey === undefined ? undefined : selectAnimation(this.manifest.animations[gameKey], 'body');
    if (gameBody !== undefined) return gameBody;
    const preferredKey = BODY_KEYS[intent.kind] ?? 'body_idle';
    const specialised = this.manifest.animations[`${preferredKey}_${intent.emotionalTone}`];
    const preferred = this.manifest.animations[preferredKey];
    const idle = this.manifest.animations.body_idle;
    const legacyKeys: Partial<Record<AnyAnimationIntentKind, string>> = {
      grab_edge: 'body_climb_wall', jump_travel: 'body_jump', pull_up_edge: 'body_climb_wall',
      sit_edge_settle: 'body_sit', sit_edge_sleep: 'body_sleep', cursor_play: 'body_wave',
      stumble: 'body_crouch_examine', recover: 'body_idle',
    };
    const legacyKey = legacyKeys[intent.kind];
    const body = selectAnimation(specialised, 'body') ?? selectAnimation(preferred, 'body')
      ?? (legacyKey === undefined ? undefined : selectAnimation(this.manifest.animations[legacyKey], 'body'))
      ?? (intent.kind === 'sit_edge' ? selectAnimation(this.manifest.animations.body_sit, 'body') : undefined)
      ?? selectAnimation(idle, 'body') ?? systemBody();
    const fallback = intent.kind === 'pull_up_edge' ? TRAVERSAL_SPRITE_FALLBACKS.pull_up_edge
      : intent.kind === 'grab_edge' ? TRAVERSAL_SPRITE_FALLBACKS.grab_edge
      : intent.kind === 'jump_travel' || intent.kind === 'jump' ? TRAVERSAL_SPRITE_FALLBACKS.jump_travel
      : intent.kind === 'climb_wall' && intent.loop === 'none' ? TRAVERSAL_SPRITE_FALLBACKS.grab_edge : undefined;
    if (fallback === undefined || body.key !== fallback.key) return body;
    const frame = body.frames[fallback.frame];
    if (frame === undefined) return body;
    return { ...body, frames: [frame], framesCount: 1,
      frameMeta: body.frameMeta?.slice(fallback.frame, fallback.frame + 1) };
  }

  private resolveFace(
    intent: AnyAnimationIntent,
    body: NormalizedSpriteAnimationDef
  ): (ResolvedOverlayTrack & { readonly category: 'face' }) | undefined {
    if (!this.enableFaceOverlays) return undefined;
    const compatibility = body.faceOverlay;
    if (compatibility?.mode !== 'overlay' || compatibility.anchor === undefined) return undefined;

    const requestedKey = intent.expressionHint === undefined ? undefined : FACE_KEYS[intent.expressionHint];
    const allowedKeys = compatibility.allowedFaceKeys ?? [];
    const requestedAnimation = requestedKey !== undefined && allowedKeys.includes(requestedKey)
      ? selectAnimation(this.manifest.animations[requestedKey], 'face')
      : undefined;
    const fallbackAnimation = compatibility.fallback === 'none'
      ? undefined
      : selectAnimation(this.manifest.animations[compatibility.fallback], 'face');
    const animation = requestedAnimation ?? fallbackAnimation;
    if (animation === undefined) return undefined;
    const isDiscreteGaze = animation.key === 'face_gaze';
    return {
      ...toOverlayTrack(animation, 'face', 'face', 20, isDiscreteGaze ? 'hold' : 'loop', 'normal'),
      anchorName: compatibility.anchor,
      ...(isDiscreteGaze ? {
        fixedFrameIndex: gazeFrameIndex(intent.gazeDirection),
      } : {}),
    };
  }

  private resolveGazeRig(intent: AnyAnimationIntent, body: NormalizedSpriteAnimationDef) {
    const hint = intent.expressionHint;
    if (!this.enableContinuousGaze || !this.enableFaceOverlays || (hint !== undefined && hint !== 'idle' && hint !== 'gaze') ||
      body.faceOverlay?.mode !== 'overlay' || !body.faceOverlay.allowedFaceKeys?.includes('face_gaze') ||
      body.faceOverlay.anchor === undefined) return undefined;
    const base = selectAnimation(this.manifest.animations.face_gaze_base, 'face');
    const pupils = selectAnimation(this.manifest.animations.pupils_gaze, 'face');
    if (base === undefined || pupils === undefined) return undefined;
    const anchorName = body.faceOverlay.anchor;
    return {
      face: { ...toOverlayTrack(base, 'face', 'face', 20, 'hold', 'normal'), anchorName, fixedFrameIndex: 0 },
      pupils: { ...toOverlayTrack(pupils, 'face', 'pupils', 21, 'hold', 'normal'), anchorName, fixedFrameIndex: 0 },
    };
  }

  private resolveExpression(intent: AnyAnimationIntent): (ResolvedOverlayTrack & { readonly category: 'expression' }) | undefined {
    const key = intent.expressionHint === undefined ? undefined : EXPRESSION_KEYS[intent.expressionHint];
    const animation = key === undefined ? undefined : selectAnimation(this.manifest.animations[key], 'expression');
    return animation === undefined
      ? undefined
      : toOverlayTrack(animation, 'expression', 'expression', 21, 'hold', 'normal');
  }

  private resolveProp(intent: AnyAnimationIntent): (ResolvedOverlayTrack & { readonly category: 'props' }) | undefined {
    if (intent.propHint === 'book' && intent.kind !== 'book_with_book') return undefined;
    if (intent.propHint === undefined || intent.propHint === 'none') return undefined;
    const config = PROP_CONFIG[intent.propHint];
    const animation = selectAnimation(this.manifest.animations[config.key], 'props');
    return animation === undefined
      ? undefined
      : toOverlayTrack(animation, 'props', config.id, config.zIndex, config.playbackMode, config.blendMode);
  }
}

function gazeFrameIndex(direction: AnimationIntent['gazeDirection']): number {
  switch (direction) {
    case 'left': return 0;
    case 'right': return 1;
    case 'up': return 2;
    case 'down':
    default: return 3;
  }
}

function toDebugFullCanvasFaceTrack(
  animation: NormalizedSpriteAnimationDef,
  rootPivot: SpritePoint
): ResolvedOverlayTrack & { readonly category: 'face' } {
  const track = toOverlayTrack(animation, 'face', 'face', 20, 'loop', 'normal');
  return {
    ...track,
    pivot: rootPivot,
    offset: ZERO_POINT,
    frames: track.frames.map((frame) => ({ ...frame, pivot: rootPivot })),
  };
}

function selectAnimation(
  animation: NormalizedSpriteAnimationDef | undefined,
  layer: SpriteLayerCategory
): NormalizedSpriteAnimationDef | undefined {
  return animation?.layer === layer ? animation : undefined;
}

function toBodyTrack(animation: NormalizedSpriteAnimationDef): ResolvedBodyTrack {
  return {
    canvasSize: animation.canvasSize ?? DEFAULT_VIEWPORT,
    id: 'base_body',
    category: 'body',
    animationKey: animation.key,
    frames: animation.frames,
    fps: animation.fps,
    zIndex: 10,
    blendMode: 'normal',
    pivot: animation.pivot ?? DEFAULT_SPRITE_PIVOT,
    offset: ZERO_POINT,
    opacity: 1,
    defaultAnchors: animation.defaultAnchors,
    frameMeta: animation.frameMeta,
  };
}

function toOverlayTrack<TCategory extends 'face' | 'expression' | 'props'>(
  animation: NormalizedSpriteAnimationDef,
  category: TCategory,
  id: string,
  zIndex: number,
  playbackMode: 'hold' | 'loop',
  blendMode: RenderBlendMode
): ResolvedOverlayTrack & { readonly category: TCategory } {
  const defaultPivot = category === 'face' || category === 'expression' ? DEFAULT_FACE_PIVOT : DEFAULT_SPRITE_PIVOT;
  return {
    canvasSize: animation.canvasSize ?? DEFAULT_VIEWPORT,
    id: id as ResolvedOverlayTrack['id'],
    category,
    animationKey: animation.key,
    frames: animation.frames,
    fps: animation.fps,
    zIndex,
    playbackMode,
    blendMode,
    pivot: animation.pivot ?? defaultPivot,
    offset: ZERO_POINT,
    opacity: 1,
    defaultAnchors: animation.defaultAnchors,
    frameMeta: animation.frameMeta,
  };
}

function createBlush(rootPivot: SpritePoint): ProceduralBlushDef {
  return {
    id: 'procedural_blush',
    intensity: 1,
    radius: 18,
    opacity: 0.8,
    color: '#ff4d8d',
    blendMode: 'normal',
    leftCheek: { x: rootPivot.x - 48, y: rootPivot.y - 12 },
    rightCheek: { x: rootPivot.x + 48, y: rootPivot.y - 12 },
  };
}

function systemBody(): NormalizedSpriteAnimationDef {
  return {
    key: 'system_default_idle',
    category: 'body/idle',
    layer: 'body',
    frames: [{ source: 'system://wisp/default_idle.svg', durationMs: 1000, pivot: DEFAULT_SPRITE_PIVOT }],
    framesCount: 1,
    fps: 1,
    pivot: DEFAULT_SPRITE_PIVOT,
    canvasSize: DEFAULT_VIEWPORT,
    tags: [],
  };
}
