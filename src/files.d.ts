// The files a screen may import: pictures, sounds and fonts come as an address to use (`img.src = card`), styles just load.
declare module '*.css' {}
declare module '*.svg' { const url: string; export default url }
declare module '*.png' { const url: string; export default url }
declare module '*.jpg' { const url: string; export default url }
declare module '*.jpeg' { const url: string; export default url }
declare module '*.webp' { const url: string; export default url }
declare module '*.gif' { const url: string; export default url }
declare module '*.mp3' { const url: string; export default url }
declare module '*.ogg' { const url: string; export default url }
declare module '*.wav' { const url: string; export default url }
declare module '*.m4a' { const url: string; export default url }
declare module '*.woff2' { const url: string; export default url }
