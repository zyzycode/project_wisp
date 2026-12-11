import { WindowFocus } from './Chat/WindowFocus';
import { ScreenObservation } from './Chat/ScreenObservation';
import { ObservationSettings } from './Interaction/ObservationSettings';
import { AIConnectionSettings } from './Interaction/AIConnectionSettings';
import { WindowHelpCard } from './Interaction/WindowHelpCard';
import React, { useCallback, useState } from 'react';
import type { RenderPresentationState } from '../render-engine';
import { PET_PRESENTATION_LAYOUT, calculateWindowRootPivotOffset } from '../../shared/pet-presentation-layout';
import { CharacterRenderer } from './Character/CharacterRenderer';
import { MemoryCards } from './Chat/MemoryCards';
import { VoiceInputControls } from './Chat/VoiceInputControls';
import { VoiceOutputControls } from './Chat/VoiceOutputControls';
import { VoiceSettings } from './Interaction/VoiceSettings';
import { ChatInput } from './Chat/ChatInput';
import { SpeechBubble } from './Chat/SpeechBubble';
import { DebugHUD } from './Debug';
import { LogViewer } from './Debug/LogViewer';
import { ContextMenu } from './Interaction/ContextMenu';
import { AnimationPreviewControls } from './Interaction/AnimationPreviewControls';
import type { useDesktopPetController } from '../hooks/useDesktopPetController';

export interface PetOverlayProps {
  readonly model: ReturnType<typeof useDesktopPetController>;
}

const VOICE_PANEL_VISIBILITY_KEY = 'wisp.ui.showVoicePanel';

/** Pure React surface for the state and callbacks composed by DesktopPet. */
export const PetOverlay: React.FC<PetOverlayProps> = ({ model }) => {
  const [presentation, setPresentation] = useState<RenderPresentationState>();
  const [assetLoadError, setAssetLoadError] = useState<string>();
  const [showVoicePanel, setShowVoicePanel] = useState(() => {
    try {
      return window.localStorage.getItem(VOICE_PANEL_VISIBILITY_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const changeVoicePanelVisibility = (visible: boolean): void => {
    setShowVoicePanel(visible);
    try {
      window.localStorage.setItem(VOICE_PANEL_VISIBILITY_KEY, String(visible));
    } catch {
      // The preference still applies for the current session.
    }
  };
  const { setMenuOpen } = model;
  const closeMenu = useCallback(() => setMenuOpen(false), [setMenuOpen]);
  const labelAnchor = calculateWindowRootPivotOffset(PET_PRESENTATION_LAYOUT);
  const { dialogue } = model;
  const brain = model.bodySnapshot?.brain;
  const dialogueCue = dialogue.isThinking ? 'waiting'
    : dialogue.canSubmit && dialogue.voiceState.phase === 'listening' ? 'listening' : undefined;
  const dialogueCueText = dialogueCue === 'waiting' ? 'Думаю…'
    : dialogueCue === 'listening' ? 'Слушаю' : '';
  const bodyDialogueCue = brain?.motion.phase === 'grounded' &&
    brain.motion.positionAuthority !== 'forced' && !model.isDragging &&
    brain.visualIntent.priority !== 'critical' && brain.visualIntent.priority !== 'high' &&
    model.debugAnimationSelection === undefined ? dialogueCue : undefined;
  const debugHud = (
    <DebugHUD
      runtimeDiagnostics={{ brain: model.bodySnapshot?.brain, presentation, assetLoadError }}
      needs={model.debugTelemetry.character.needs}
      relationship={model.debugTelemetry.character.relationship}
      tone={model.debugTelemetry.character.synthesizedTone}
      animationState={model.animState}
      animationIntent={model.characterAnimationIntent}
      fps={model.renderFps}
      position={model.position}
      isWandering={model.isWandering}
      flipX={model.flipX}
      bodyAnimationKeys={model.manifestAnimations.bodyKeys}
      faceAnimationKeys={model.manifestAnimations.faceKeys}
      selectedBodyAnimationKey={model.inspectorBodyKey}
      selectedFaceAnimationKey={model.inspectorFaceKey}
      showAnchorPoint={model.showAnchorPoint}
      onSelectBodyAnimation={(key) => {
        model.setInspectorBodyKey(key);
        if (key === null) model.setInspectorFaceKey(null);
      }}
      onSelectManifestFace={model.setInspectorFaceKey}
      onToggleAnchorPoint={() => model.setShowAnchorPoint((visible) => !visible)}
    />
  );

  return (
    <div
      className={`pet-container ${model.isDragging ? 'is-dragging' : ''} ${model.isWandering ? 'is-wandering' : ''} ${model.menuOpen ? 'menu-is-open' : ''}`}
      style={{ paddingLeft: PET_PRESENTATION_LAYOUT.characterRect.x,
        paddingTop: PET_PRESENTATION_LAYOUT.characterRect.y,
        '--character-top': `${PET_PRESENTATION_LAYOUT.characterRect.y}px`,
      } as React.CSSProperties}
    >
      <div className={`chat-overlay ${model.dialogue.chatOpen ? 'has-input' : ''}`}>
        <SpeechBubble message={model.dialogue.currentMessage} onDismiss={model.dialogue.dismissMessage} />
        {model.dialogue.chatOpen && <MemoryCards {...model.dialogue.memoryCards} />}
        <WindowFocus bridge={window.wispAPI?.windowFocus} open={model.dialogue.chatOpen}
          identity={model.bodySnapshot?.brain ? { streamId: model.bodySnapshot.brain.streamId, conversationId: model.bodySnapshot.brain.dialogue.conversationId } : null} />
        <ScreenObservation bridge={window.wispAPI?.screenObservation} open={model.dialogue.chatOpen}
          identity={model.bodySnapshot?.brain ? { streamId: model.bodySnapshot.brain.streamId, conversationId: model.bodySnapshot.brain.dialogue.conversationId } : null} />
        <ChatInput
          canSubmit={model.dialogue.canSubmit}
          errorMessage={model.dialogue.error}
          submissionMessage={model.dialogue.submissionMessage}
          replyTopic={model.dialogue.replyTopic}
          cancelTopic={model.dialogue.cancelTopic}
          isOpen={model.dialogue.chatOpen}
          onSendMessage={model.dialogue.handleSendMessage}
          onClose={model.dialogue.closeChat}
        />
      </div>
      <div className="pet-voice-panel" style={{ left: `min(50%, ${labelAnchor.x}px)` }}
        hidden={!showVoicePanel || model.dialogue.chatOpen || model.dialogue.currentMessage !== null}>
        <VoiceInputControls client={model.dialogue.voice} state={model.dialogue.voiceState}
          available={model.dialogue.voiceAvailable} contextReady={model.dialogue.voiceContextReady} />
        <VoiceOutputControls client={model.dialogue.voiceOutput} state={model.dialogue.outputState}
          available={model.dialogue.outputAvailable} />
      </div>
      <ContextMenu
        externalWindowSupport={model.bodySnapshot?.brain.externalWindowSupport}
        isOpen={model.menuOpen}
        tone={model.debugTelemetry.character.synthesizedTone}
        autoWanderEnabled={model.autoWanderEnabled}
        quietMode={model.quietMode}
        onToggleQuietMode={model.toggleQuietMode}
        isSleeping={model.isSleeping}
        debugHudEnabled={model.debugHudEnabled}
        debugHudVisible={model.debugHudVisible}
        isAlwaysOnTop={model.isAlwaysOnTop}
        debugContent={debugHud}
        logContent={model.debugHudEnabled ? <LogViewer logs={model.debugTelemetry.logs} onClear={model.clearDebugLogs} /> : undefined}
        aiConnectionContent={<AIConnectionSettings bridge={window.wispAPI?.aiConnection} initiative={window.wispAPI?.initiative}
          initiativeStatus={model.bodySnapshot?.brain.initiativeStatus} streamId={model.bodySnapshot?.brain.streamId} open={model.menuOpen} />}
        observationContent={<ObservationSettings bridge={window.wispAPI?.observationCommand} streamId={model.bodySnapshot?.brain.streamId} open={model.menuOpen} />}
        voiceContent={<VoiceSettings output={model.dialogue.voiceOutput} outputState={model.dialogue.outputState}
          input={model.dialogue.voice} inputState={model.dialogue.voiceState} contextReady={model.dialogue.voiceContextReady}
          showVoicePanel={showVoicePanel} onChangeVoicePanelVisibility={changeVoicePanelVisibility} />}
        previewContent={<AnimationPreviewControls
          bodyKeys={model.manifestAnimations.bodyKeys}
          faceKeys={model.manifestAnimations.faceKeys}
          bodyKey={model.inspectorBodyKey}
          faceKey={model.inspectorFaceKey}
          loop={model.previewLoop}
          onSelectBody={model.setInspectorBodyKey}
          onSelectFace={model.setInspectorFaceKey}
          onToggleLoop={model.togglePreviewLoop}
          onReplay={model.replayPreview}
        />}
        onClose={closeMenu}
        onPet={model.petFromMenu}
        onPlay={model.playFromMenu}
        onFeed={model.feedFromMenu}
        onThink={model.showRandomThought}
        onToggleSleep={model.toggleSleep}
        onToggleWander={model.toggleWander}
        onToggleDebugHud={() => model.setDebugHudVisible((visible) => !visible)}
        onToggleAlwaysOnTop={model.toggleAlwaysOnTop}
        onResetPosition={model.handleResetPosition}
        onQuit={model.closeApp}
      />
      <CharacterRenderer
        expression={model.expression}
        visualState={model.visualState}
        dialogueCue={bodyDialogueCue}
        isDragging={model.isDragging}
        debugAnimationSelection={model.debugAnimationSelection}
        showAnchorPoint={model.showAnchorPoint}
        onManifestAnimationsLoaded={model.setManifestAnimations}
        onPresentationChanged={model.debugHudEnabled && (model.debugHudVisible || model.menuOpen) ? setPresentation : undefined}
        onAssetLoadError={model.debugHudEnabled ? setAssetLoadError : undefined}
        onAnimationCompleted={model.handleAnimationCompleted}
        onAnimationRejected={model.handleAnimationRejected}
        onGazeDirectionChanged={model.handleGazeDirectionChanged}
        gazeEnabled={model.gazeEnabled}
        globalCursor={model.bodySnapshot?.globalCursor}
        cursorObservationEnabled={model.cursorObservationEnabled}
        onCursorObserved={model.handleCursorObserved}
        onPointerDown={model.drag.onPointerDown}
        onClick={model.handlePetClick}
        onDoubleClick={model.handlePetDoubleClick}
        onContextMenu={model.handleContextMenu}
      />
      {model.debugHudEnabled && model.debugHudVisible && !model.menuOpen ? debugHud : null}
      {model.bodySnapshot?.brain.windowHelp && <div data-wisp-interactive="true" style={{ position: 'absolute', left: 8, top: 8, maxWidth: 280 }}>
        <WindowHelpCard status={model.bodySnapshot.brain.windowHelp} streamId={model.bodySnapshot.brain.streamId} bridge={window.wispAPI?.windowHelp} />
      </div>}
      <div className="pet-label" data-wisp-interactive="true" onClick={model.toggleChat}
        style={{ left: labelAnchor.x, top: labelAnchor.y + 2 }}>
        💬 Wisp • {dialogueCue === undefined ? model.isWandering ? 'wandering' : model.animState : null}
        <span role="status">{dialogueCueText}</span>{' '}
        {model.debugTelemetry.character.synthesizedTone === 'affectionate' ? '💖' : ''}
      </div>
    </div>
  );
};
