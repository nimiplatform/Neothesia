import type { Locale } from './types';

export interface NeothesiaStrings {
  readonly appSubtitle: string;
  readonly library: string;
  readonly songsCountLabel: string;
  readonly importMidi: string;
  readonly exportMidi: string;
  readonly exportJson: string;
  readonly dropMidiHint: string;
  readonly searchSongs: string;
  readonly play: string;
  readonly pause: string;
  readonly restart: string;
  readonly tempo: string;
  readonly bothHands: string;
  readonly rightHand: string;
  readonly leftHand: string;
  readonly waitMode: string;
  readonly waitingForNotes: string;
  readonly loopAB: string;
  readonly measure: string;
  readonly chordReadout: string;
  readonly readyToPlay: string;
  readonly fingeringTips: string;
  readonly practiceLog: string;
  readonly noPracticeLogs: string;
  readonly keyboardHint: string;
  readonly webMidiConnected: string;
  readonly aiCoachBtn: string;
  readonly aiDrawerTitle: string;
  readonly aiDrawerSubtitle: string;
  readonly aiModelSlotLabel: string;
  readonly aiGoalLabel: string;
  readonly aiGoalPlaceholder: string;
  readonly aiSampleBtn: string;
  readonly aiGenerateBtn: string;
  readonly aiGeneratingBtn: string;
  readonly aiCancelBtn: string;
  readonly aiApplyBtn: string;
  readonly aiAppliedBadge: string;
  readonly aiPreviewHeading: string;
  readonly aiNotice: string;
  readonly notesUnit: string;
  readonly beatsUnit: string;
  readonly accuracyLabel: string;
  readonly sourceBuiltin: string;
  readonly sourceMidi: string;
  readonly sourceAi: string;
}

const EN: NeothesiaStrings = {
  appSubtitle: 'Piano Practice Studio',
  library: 'Repertoire',
  songsCountLabel: 'songs',
  importMidi: 'Import .mid',
  exportMidi: 'Export .mid',
  exportJson: 'Export JSON',
  dropMidiHint: 'Drop a .mid file here or click Import .mid',
  searchSongs: 'Search songs or composers…',
  play: 'Play',
  pause: 'Pause',
  restart: 'Restart',
  tempo: 'Tempo',
  bothHands: 'Both',
  rightHand: 'Right',
  leftHand: 'Left',
  waitMode: 'Wait-for-Note',
  waitingForNotes: 'Waiting for key',
  loopAB: 'A–B Loop',
  measure: 'Bar',
  chordReadout: 'Chord',
  readyToPlay: 'Press keys or Play',
  fingeringTips: 'Fingering & Practice Notes',
  practiceLog: 'Practice Log',
  noPracticeLogs: 'Complete a play-through or Wait-for-Note run to record session accuracy.',
  keyboardHint: 'Keys: A W S E D F T G Y H U J K (Z/X octave)',
  webMidiConnected: 'MIDI In',
  aiCoachBtn: 'AI Coach',
  aiDrawerTitle: 'AI Piano Etude & Fingering Coach',
  aiDrawerSubtitle: 'Compose a custom playable two-hand etude with fingering guidance',
  aiModelSlotLabel: 'Model Slot · piano_coach',
  aiGoalLabel: 'Practice Goal',
  aiGoalPlaceholder:
    'Describe key, tempo, technical focus (arpeggios, left-hand octaves, jazz voicings…)',
  aiSampleBtn: 'Load Sample Goal',
  aiGenerateBtn: 'Compose Etude',
  aiGeneratingBtn: 'Composing…',
  aiCancelBtn: 'Cancel',
  aiApplyBtn: 'Load Etude into Waterfall',
  aiAppliedBadge: 'Loaded onto waterfall',
  aiPreviewHeading: 'Composed Etude Preview',
  aiNotice: 'AI-composed music notation and fingering guidance — review and adapt to your hand span.',
  notesUnit: 'notes',
  beatsUnit: 'beats',
  accuracyLabel: 'Accuracy',
  sourceBuiltin: 'Built-in',
  sourceMidi: 'MIDI',
  sourceAi: 'AI Etude',
};

const ZH: NeothesiaStrings = {
  appSubtitle: '钢琴瀑布流练习室',
  library: '曲目库',
  songsCountLabel: '首曲目',
  importMidi: '导入 .mid',
  exportMidi: '导出 .mid',
  exportJson: '导出 JSON',
  dropMidiHint: '拖放 .mid 文件到此处，或点击导入',
  searchSongs: '搜索曲名或作曲家…',
  play: '播放',
  pause: '暂停',
  restart: '重播',
  tempo: '速度',
  bothHands: '双手',
  rightHand: '右手',
  leftHand: '左手',
  waitMode: '等待跟弹',
  waitingForNotes: '等待按键',
  loopAB: 'A–B 循环',
  measure: '小节',
  chordReadout: '和弦',
  readyToPlay: '弹奏琴键或点击播放',
  fingeringTips: '指法与练习建议',
  practiceLog: '练习记录',
  noPracticeLogs: '完成一次演奏或跟弹练习后将自动记录准确率。',
  keyboardHint: '键盘弹奏: A W S E D F T G Y H U J K（Z/X 切换八度）',
  webMidiConnected: 'MIDI 设备',
  aiCoachBtn: 'AI 教练',
  aiDrawerTitle: 'AI 钢琴练习曲与指法教练',
  aiDrawerSubtitle: '按需生成可直接加载到瀑布流弹奏的双手练习曲与指法建议',
  aiModelSlotLabel: '模型槽位 · piano_coach',
  aiGoalLabel: '练习目标',
  aiGoalPlaceholder: '描述调性、速度与技巧重点（如 C 小调琶音、左手八度、爵士和弦配置…）',
  aiSampleBtn: '填入示例目标',
  aiGenerateBtn: '生成练习曲',
  aiGeneratingBtn: '正在谱曲…',
  aiCancelBtn: '取消',
  aiApplyBtn: '加载到瀑布流弹奏',
  aiAppliedBadge: '已加载到瀑布流',
  aiPreviewHeading: '练习曲预览',
  aiNotice: 'AI 生成的练习曲与指法建议仅供参考，请结合自身手型灵活调整。',
  notesUnit: '音符',
  beatsUnit: '拍',
  accuracyLabel: '准确率',
  sourceBuiltin: '内置',
  sourceMidi: 'MIDI',
  sourceAi: 'AI 练习曲',
};

export function getStrings(locale: Locale): NeothesiaStrings {
  return locale === 'zh' ? ZH : EN;
}
