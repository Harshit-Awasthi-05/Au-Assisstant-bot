import { useState, useEffect, useRef, type MutableRefObject } from 'react';
import type { BrowserSpeechRecognition, LanguageCode, VoiceState } from '../types';

export function useVoice(
  language: LanguageCode,
  chatEpochRef: MutableRefObject<number>
) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceErrorMsg, setVoiceErrorMsg] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const startVoiceInput = () => {
    setVoiceErrorMsg('');
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setVoiceState('error');
      setVoiceErrorMsg('Web Speech API is not supported in this browser. Please type your question.');
      return;
    }

    const voiceEpoch = chatEpochRef.current;

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = language === 'HI' ? 'hi-IN' : 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (chatEpochRef.current !== voiceEpoch) return;
        setVoiceState('listening');
      };
      recognition.onresult = (event) => {
        if (chatEpochRef.current !== voiceEpoch) return;
        setVoiceState('processing');
        const transcript = event.results[0][0].transcript;
        setTimeout(() => {
          if (chatEpochRef.current !== voiceEpoch) return;
          setVoiceTranscript(transcript);
          setVoiceState('idle');
        }, 250);
      };
      recognition.onerror = () => {
        if (chatEpochRef.current !== voiceEpoch) return;
        setVoiceState('error');
        setVoiceErrorMsg('Microphone unavailable or permission denied. You can type your question below.');
      };
      recognition.onend = () => {
        if (chatEpochRef.current !== voiceEpoch) return;
        setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceState('error');
      setVoiceErrorMsg('Could not start voice capture. Please type your question.');
    }
  };

  const stopVoiceInput = () => {
    recognitionRef.current?.stop();
    setVoiceState('idle');
  };

  const toggleReadAloud = (msgId: string, text: string, msgLang: LanguageCode) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/\*\*/g, '').replace(/\[\d+\]/g, '');
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = msgLang === 'HI' ? 'hi-IN' : 'en-IN';
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  };

  const resetVoice = () => {
    recognitionRef.current?.stop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setVoiceTranscript('');
    setVoiceState('idle');
    setVoiceErrorMsg('');
  };

  return {
    voiceState,
    setVoiceState,
    voiceTranscript,
    setVoiceTranscript,
    voiceErrorMsg,
    speakingMsgId,
    startVoiceInput,
    stopVoiceInput,
    toggleReadAloud,
    resetVoice,
  };
}
