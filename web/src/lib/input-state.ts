import type { Example } from './types'
export type InputMode = 'url' | 'qr' | 'camera'
export type InputState = {
  tab: InputMode
  url: string
  expected: string
  follow: boolean
  photo: File | null
  fileName: string
  cropping: boolean
}
export const initialInput: InputState = {
  tab: 'url',
  url: '',
  expected: '',
  follow: true,
  photo: null,
  fileName: '',
  cropping: false,
}
export type InputAction =
  | { type: 'mode'; tab: InputMode }
  | { type: 'url' | 'expected'; value: string }
  | { type: 'follow'; value: boolean }
  | { type: 'photoStart' }
  | { type: 'photoReady'; file: File }
  | { type: 'decoded'; url: string; fileName: string }
  | { type: 'crop'; open: boolean }
  | { type: 'cameraStart' }
  | { type: 'example'; example: Example }
  | { type: 'again' }
export function inputReducer(state: InputState, action: InputAction): InputState {
  switch (action.type) {
    case 'mode':
      if (state.tab === action.tab) return state
      return {
        ...state,
        tab: action.tab,
        cropping: false,
        ...(action.tab === 'url' ? {} : { url: '', photo: null, fileName: '' }),
      }
    case 'url':
    case 'expected':
      return { ...state, [action.type]: action.value }
    case 'follow':
      return { ...state, follow: action.value }
    case 'photoStart':
      return { ...state, tab: 'qr', url: '', photo: null, fileName: '', cropping: false }
    case 'photoReady':
      return { ...state, photo: action.file }
    case 'decoded':
      return { ...state, url: action.url, fileName: action.fileName }
    case 'crop':
      return { ...state, cropping: action.open && !!state.photo }
    case 'cameraStart':
      return { ...state, url: '', fileName: '' }
    case 'example':
      return {
        ...state,
        tab: 'url',
        url: action.example.url,
        expected: action.example.expected_domain ?? '',
        photo: null,
        fileName: '',
        cropping: false,
      }
    case 'again':
      return { ...initialInput, follow: state.follow }
  }
}
