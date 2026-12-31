import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../stores/useGameStore';
import { multiplayerRig } from './multiplayerRig';

/**
 * Opt-in proximity WebRTC voice chat controller.
 * Mounts a single THREE.AudioListener on the active camera and publishes the
 * user's microphone stream only while muted=false and connected to a room.
 */
export function VoiceChat() {
  const camera = useThree((s) => s.camera);
  const voiceEnabled = useGameStore((s) => s.voiceEnabled);
  const mpStatus = useGameStore((s) => s.multiplayer.status);
  const localStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const listener = new THREE.AudioListener();
    camera.add(listener);
    multiplayerRig.audioListener = listener;
    return () => {
      multiplayerRig.audioListener = null;
      camera.remove(listener);
    };
  }, [camera]);

  useEffect(() => {
    let cancelled = false;

    const stopCurrentStream = () => {
      const stream = localStreamRef.current;
      if (stream) {
        multiplayerRig.adapter.detachAudioStream(stream);
        stream.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
    };

    if (!voiceEnabled || mpStatus !== 'connected') {
      stopCurrentStream();
      return;
    }

    async function enableMic() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          useGameStore.getState().setVoiceEnabled(false);
          useGameStore
            .getState()
            .showToast('Microphone unavailable in this browser', 'warning');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        await multiplayerRig.adapter.attachAudioStream(stream);
        useGameStore.getState().showToast('Proximity voice mic live [N]', 'success');
      } catch {
        if (!cancelled) {
          useGameStore.getState().setVoiceEnabled(false);
          useGameStore
            .getState()
            .showToast('Microphone permission denied or unavailable', 'warning');
        }
      }
    }

    void enableMic();

    return () => {
      cancelled = true;
      stopCurrentStream();
    };
  }, [voiceEnabled, mpStatus]);

  return null;
}
