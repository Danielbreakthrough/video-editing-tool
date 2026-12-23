export type SceneType = 'title' | 'lines' | 'story' | 'quote' | 'compare' | 'image' | 'sketch' | 'outro'

export const TRANSITIONS = [
  'erase',
  'ink',
  'page',
  'iris',
  'slide',
  'zoom',
  'blinds',
  'split',
  'flip',
  'dissolve',
  'cut',
] as const
export type Transition = (typeof TRANSITIONS)[number]

export const TRANSITION_LABELS: Record<Transition | 'auto', string> = {
  auto: 'Auto (a different one each scene)',
  erase: 'Eraser wipe',
  ink: 'Ink flood',
  page: 'Page turn',
  iris: 'Iris circle',
  slide: 'Slide push',
  zoom: 'Zoom through',
  blinds: 'Blinds',
  split: 'Split open',
  flip: 'Board flip',
  dissolve: 'Glow dissolve',
  cut: 'Hard cut',
}

export type ThemeId = 'whiteboard' | 'paper' | 'chalkboard' | 'blueprint' | 'kraft' | 'dark'
export type BannerStyle = 'ribbon' | 'tag' | 'marker'
export type Aspect = '16:9' | '9:16' | '1:1'
export type Quality = 'draft' | '720p' | '1080p'
export type Mode = 'then' | 'together'

export type StagePosition = 'left' | 'center' | 'right'
export type StageEntrance = 'fade' | 'slide-left' | 'slide-right' | 'pop'
export type StageExit = 'fade' | 'slide-left' | 'slide-right' | 'none'

export interface Character {
  id: string
  name: string
  notes: string
}

export interface CharacterStage {
  characterId: string
  action: string
  position: StagePosition
  scale: number
  entrance: StageEntrance
  exit: StageExit
}

export interface Scene {
  id: string
  type: SceneType
  title: string
  text: string
  lines: string
  right: string
  author: string
  say: string
  visualCue: string
  staging: CharacterStage[]
  mode: '' | Mode
  transition: '' | Transition
  hold: number
  align: '' | 'left' | 'center'
  thumbnail: boolean
  imageKey?: string
  imagePrompt?: string
  zoom?: 'in' | 'out'
}

export interface StoryDraftScene {
  id: string
  title: string
  narration: string
  visualCue: string
  imagePrompt: string
  imageKey: string
  zoom: 'in' | 'out'
}

export interface Project {
  storyMode: boolean
  storyDraft?: StoryDraftScene[]
  description: string
  durationMinutes: 2 | 5 | 10 | 15 | 20 | 30
  language: string
  characters: Character[]
  banner: string
  bannerStyle: BannerStyle
  theme: ThemeId
  aspect: Aspect
  quality: Quality
  mode: Mode
  hand: boolean
  transition: Transition | 'auto'
  transitionSecs: number
  drawSpeed: number
  voice: string
  rate: number
  pitch: number
  noVoice: boolean
  musicVolume: number
  duck: boolean
  sfx: boolean
  sfxVolume: number
  captions: boolean
  progressBar: boolean
  handle: string
  watermarkOpacity: number
  scenes: Scene[]
}

export interface ThemeColors {
  label: string
  bgTop: string
  bgBot: string
  bannerBg: string
  bannerFg: string
  ink: string
  accent: string
  alt: string
  highlight: string
  hand: boolean
}

export const THEMES: Record<ThemeId, ThemeColors> = {
  whiteboard: {
    label: 'Whiteboard',
    bgTop: '#FDFDFC',
    bgBot: '#ECEFF3',
    bannerBg: '#212B3D',
    bannerFg: '#FFFFFF',
    ink: '#181A20',
    accent: '#D62828',
    alt: '#1E60D2',
    highlight: '#FFE246',
    hand: true,
  },
  paper: {
    label: 'Notebook paper',
    bgTop: '#FBF7EA',
    bgBot: '#F3EBD4',
    bannerBg: '#182454',
    bannerFg: '#FFFFFF',
    ink: '#1C265A',
    accent: '#C81E2D',
    alt: '#1C7646',
    highlight: '#FFDE59',
    hand: true,
  },
  chalkboard: {
    label: 'Chalkboard',
    bgTop: '#2A4236',
    bgBot: '#1C2E26',
    bannerBg: '#ECE8DC',
    bannerFg: '#203028',
    ink: '#F0F0E8',
    accent: '#FFC45C',
    alt: '#8CD2FF',
    highlight: '#FF8CA0',
    hand: false,
  },
  blueprint: {
    label: 'Blueprint',
    bgTop: '#164084',
    bgBot: '#0E2C62',
    bannerBg: '#F0F6FF',
    bannerFg: '#0E2C62',
    ink: '#ECF4FF',
    accent: '#FFD640',
    alt: '#82E6DC',
    highlight: '#FF7878',
    hand: false,
  },
  kraft: {
    label: 'Kraft paper',
    bgTop: '#CDAA7D',
    bgBot: '#BA966A',
    bannerBg: '#2C2018',
    bannerFg: '#FAF0DE',
    ink: '#281C14',
    accent: '#B01E1E',
    alt: '#184A80',
    highlight: '#FFFAE6',
    hand: true,
  },
  dark: {
    label: 'Midnight',
    bgTop: '#101832',
    bgBot: '#060A18',
    bannerBg: '#C81E2D',
    bannerFg: '#FFFFFF',
    ink: '#F5F5EB',
    accent: '#FFD640',
    alt: '#6EC8FF',
    highlight: '#C83C78',
    hand: false,
  },
}

export const SCENE_TYPES: { type: SceneType; label: string; hint: string }[] = [
  { type: 'title', label: 'Title card', hint: 'Big title with a swoosh and subtitle' },
  { type: 'lines', label: 'Lines & bullets', hint: 'Short lines, bullets, checks, highlights' },
  { type: 'story', label: 'Story paragraph', hint: 'Long text that wraps across boards' },
  { type: 'quote', label: 'Quote', hint: 'Big quote mark with an author' },
  { type: 'compare', label: 'Compare (VS)', hint: 'Two columns with a VS badge' },
  { type: 'image', label: 'Photo', hint: 'Full photo with slow zoom and caption' },
  { type: 'sketch', label: 'Sketch drawing', hint: 'Hand draws a picture, then colours it' },
  { type: 'outro', label: 'Outro', hint: 'Thanks + animated subscribe button' },
]

export const VOICES = [
  { id: 'en-US-GuyNeural', label: 'Guy · US male' },
  { id: 'en-US-AndrewNeural', label: 'Andrew · US male, warm' },
  { id: 'en-US-BrianNeural', label: 'Brian · US male, casual' },
  { id: 'en-US-ChristopherNeural', label: 'Christopher · US male, deep' },
  { id: 'en-US-JennyNeural', label: 'Jenny · US female' },
  { id: 'en-US-AriaNeural', label: 'Aria · US female, bright' },
  { id: 'en-US-EmmaNeural', label: 'Emma · US female, friendly' },
  { id: 'en-GB-RyanNeural', label: 'Ryan · British male' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia · British female' },
  { id: 'en-AU-WilliamNeural', label: 'William · Australian male' },
  { id: 'en-NG-AbeoNeural', label: 'Abeo · Nigerian male' },
  { id: 'en-NG-EzinneNeural', label: 'Ezinne · Nigerian female' },
  { id: 'en-IN-PrabhatNeural', label: 'Prabhat · Indian male' },
  { id: 'en-IN-NeerjaNeural', label: 'Neerja · Indian female' },
  { id: 'fr-FR-HenriNeural', label: 'Henri · French male' },
  { id: 'es-ES-AlvaroNeural', label: 'Álvaro · Spanish male' },
  { id: 'pt-BR-AntonioNeural', label: 'Antônio · Portuguese (BR) male' },
  { id: 'de-DE-ConradNeural', label: 'Conrad · German male' },
]

export function uid() {
  return Math.random().toString(36).slice(2, 10)
}

export function newScene(type: SceneType, patch: Partial<Scene> = {}): Scene {
  const base: Scene = {
    id: uid(),
    type,
    title: '',
    text: '',
    lines: '',
    right: '',
    author: '',
    say: '',
    visualCue: '',
    staging: [],
    mode: '',
    transition: '',
    hold: 0,
    align: '',
    thumbnail: false,
  }
  const defaults: Partial<Record<SceneType, Partial<Scene>>> = {
    title: { text: 'Your big title', lines: 'A short subtitle' },
    lines: { lines: 'Main point\n*Accent with underline\n-A bullet\n+A check mark' },
    story: { text: 'Once upon a time...' },
    quote: { text: 'Write the quote here.', author: 'Someone' },
    compare: { lines: 'Option A\nFirst fact\nSecond fact', right: 'Option B\nFirst fact\nSecond fact' },
    image: { lines: '*Caption' },
    sketch: { lines: 'Caption' },
    outro: { lines: 'Thanks for watching!\n~See you in the next one' },
  }
  return { ...base, ...defaults[type], ...patch }
}

export function defaultProject(): Project {
  return {
    storyMode: false,
    description: '',
    durationMinutes: 5,
    language: 'English (US)',
    characters: [],
    banner: 'WEEKEND PREDICTIONS',
    bannerStyle: 'tag',
    theme: 'whiteboard',
    aspect: '16:9',
    quality: '720p',
    mode: 'then',
    hand: true,
    transition: 'auto',
    transitionSecs: 1,
    drawSpeed: 1,
    voice: 'en-US-GuyNeural',
    rate: 0,
    pitch: 0,
    noVoice: false,
    musicVolume: 0.15,
    duck: true,
    sfx: true,
    sfxVolume: 0.5,
    captions: false,
    progressBar: false,
    handle: '',
    watermarkOpacity: 0.8,
    scenes: [
      newScene('title', {
        text: 'Top 3 Matches This Weekend',
        lines: 'Predictions & scores',
        say: "Here are my top three predictions for this weekend's matches.",
        thumbnail: true,
      }),
      newScene('lines', {
        title: 'Match 1',
        lines: 'Arsenal vs Chelsea\n*Prediction: Arsenal win\n~Score: 2 - 1\n!Key player: Saka',
        say: 'First up, Arsenal against Chelsea. I think Arsenal win this one two goals to one, and Saka is the man to watch.',
      }),
      newScene('compare', {
        title: 'Form guide',
        lines: 'Arsenal\nWon 4 of last 5\n2.1 goals a game',
        right: 'Chelsea\nWon 2 of last 5\n1.4 goals a game',
        say: 'Look at the form guide. Arsenal have won four of their last five, Chelsea only two.',
      }),
      newScene('outro', { say: 'Thanks for watching. Subscribe so you never miss a prediction!' }),
    ],
  }
}

export interface Template {
  id: string
  name: string
  description: string
  build: () => Partial<Project> & { scenes: Scene[] }
}

export const TEMPLATES: Template[] = [
  {
    id: 'top-list',
    name: 'Top 5 list',
    description: 'Countdown with a title, five points and an outro',
    build: () => ({
      banner: 'TOP 5',
      scenes: [
        newScene('title', { text: 'Top 5 Things You Should Know', lines: 'Number 1 will surprise you', thumbnail: true }),
        ...[5, 4, 3, 2, 1].map((n) =>
          newScene('lines', { title: `Number ${n}`, lines: `Point number ${n}\n*Why it matters\n-Quick detail` }),
        ),
        newScene('outro'),
      ],
    }),
  },
  {
    id: 'story',
    name: 'Story time',
    description: 'Narrated story told across several boards',
    build: () => ({
      banner: 'STORY TIME',
      theme: 'paper',
      bannerStyle: 'ribbon',
      mode: 'together',
      scenes: [
        newScene('title', { text: 'The Lighthouse Keeper', lines: 'A short story', thumbnail: true }),
        newScene('story', {
          title: 'Part 1',
          text: 'Long ago, on a cliff at the edge of the world, an old keeper climbed three hundred steps every night to light a lamp that no ship had needed for years.',
        }),
        newScene('quote', { text: 'A light is never wasted.', author: 'The Keeper' }),
        newScene('outro'),
      ],
    }),
  },
  {
    id: 'explainer',
    name: 'Explainer',
    description: 'Teach a topic step by step on a chalkboard',
    build: () => ({
      banner: 'EXPLAINED',
      theme: 'chalkboard',
      bannerStyle: 'marker',
      scenes: [
        newScene('title', { text: 'How It Works', lines: 'In under two minutes', thumbnail: true }),
        newScene('lines', { title: 'The problem', lines: 'What goes wrong\n-Cause one\n-Cause two' }),
        newScene('lines', { title: 'The fix', lines: '+Step one\n+Step two\n+Step three' }),
        newScene('compare', { title: 'Before vs after', lines: 'Before\nSlow\nConfusing', right: 'After\nFast\nClear' }),
        newScene('outro'),
      ],
    }),
  },
  {
    id: 'shorts',
    name: 'YouTube Short',
    description: 'Vertical 9:16 quick-fire video with captions',
    build: () => ({
      banner: 'DID YOU KNOW?',
      aspect: '9:16',
      captions: true,
      mode: 'together',
      transition: 'iris',
      scenes: [
        newScene('title', { text: 'Did You Know?', lines: 'Fact #1', thumbnail: true }),
        newScene('lines', { lines: 'The fact\n*in one line\n!highlight the key word' }),
        newScene('outro', { lines: 'Follow for more!' }),
      ],
    }),
  },
]
