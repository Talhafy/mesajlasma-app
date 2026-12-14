import { useCallback, useEffect, useRef, useState } from 'react';

interface RecordingSession {
  conversationId: string;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  duration: number;
  finishing: boolean;
  shouldSend: boolean;
  notify: (recording: boolean) => void;
}

export function useVoiceRecorder(conversationId?: string) {
  const sessionRef = useRef<RecordingSession | null>(null);
  const [recording, setRecording] = useState<{
    conversationId: string;
    phase: 'starting' | 'recording' | 'paused';
    duration: number;
  } | null>(null);

  const getRecordingConversationId = useCallback(() => {
    const session = sessionRef.current;
    return session && !session.finishing ? session.conversationId : undefined;
  }, []);

  const stopRecording = useCallback((shouldSend: boolean) => {
    const session = sessionRef.current;
    if (!session) return;
    if (session.finishing) {
      if (!shouldSend) session.shouldSend = false;
      return;
    }

    session.finishing = true;
    session.shouldSend = shouldSend;
    setRecording(null);
    if (!session.recorder) {
      sessionRef.current = null;
      return;
    }
    if (session.recorder.state !== 'inactive') session.recorder.stop();
    session.notify(false);
  }, []);

  const cancelRecording = useCallback(() => stopRecording(false), [stopRecording]);

  useEffect(() => {
    const recordingId = getRecordingConversationId();
    if (recordingId && recordingId !== conversationId) cancelRecording();
  }, [conversationId, getRecordingConversationId, cancelRecording]);

  useEffect(() => {
    if (recording?.phase !== 'recording') return;
    const timer = window.setInterval(() => {
      const session = sessionRef.current;
      if (session?.recorder?.state !== 'recording') return;
      session.duration += 1;
      if (session.duration >= 3599) {
        stopRecording(true);
      } else {
        setRecording((previous) => previous && { ...previous, duration: session.duration });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording?.phase, stopRecording]);

  useEffect(() => () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    session?.recorder?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const startRecording = async (
    notify: RecordingSession['notify'],
    onRecorded: (audio: Blob, duration: number) => Promise<void>
  ) => {
    if (!conversationId || sessionRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      alert('Tarayıcınız ses kaydını desteklemiyor.');
      return;
    }

    const session: RecordingSession = {
      conversationId, notify, recorder: null, chunks: [], duration: 0, finishing: false, shouldSend: false
    };
    sessionRef.current = session;
    setRecording({ conversationId, phase: 'starting', duration: 0 });

    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (sessionRef.current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const recorder = new MediaRecorder(stream);
      session.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) session.chunks.push(event.data);
      };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        if (sessionRef.current !== session) return;
        sessionRef.current = null;
        setRecording(null);
        if (!session.finishing) notify(false);
        if (session.shouldSend) {
          const audio = new Blob(session.chunks, { type: recorder.mimeType || 'audio/webm' });
          void onRecorded(audio, session.duration);
        }
      };
      recorder.start();
      setRecording({ conversationId, phase: 'recording', duration: 0 });
      notify(true);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (sessionRef.current !== session) return;
      sessionRef.current = null;
      setRecording(null);
      alert('Mikrofon izni alınamadı.');
    }
  };

  const pauseResumeRecording = () => {
    const session = sessionRef.current;
    const recorder = session?.recorder;
    if (!recorder || session.conversationId !== conversationId) return;
    if (recorder.state === 'recording') {
      recorder.pause();
      setRecording((previous) => previous && { ...previous, phase: 'paused' });
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setRecording((previous) => previous && { ...previous, phase: 'recording' });
    }
  };

  const sendRecording = () => {
    if (conversationId && getRecordingConversationId() === conversationId) stopRecording(true);
  };

  const visibleRecording = recording?.conversationId === conversationId ? recording : null;
  return {
    isRecordingAudio: visibleRecording?.phase === 'recording' || visibleRecording?.phase === 'paused',
    isRecordingStarting: visibleRecording?.phase === 'starting',
    isRecordingPaused: visibleRecording?.phase === 'paused',
    recordingDuration: visibleRecording?.duration ?? 0,
    getRecordingConversationId,
    startRecording,
    pauseResumeRecording,
    cancelRecording,
    sendRecording
  };
}
