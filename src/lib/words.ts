export const words = [
  "apple", "river", "cloud", "stone", "horse", "light", "dream", "water", 
  "bread", "night", "glass", "paper", "train", "ocean", "sound", "world", 
  "plant", "heart", "clock", "house", "field", "music", "smile", "color", 
  "mouse", "table", "chair", "phone", "watch", "shoe", "shirt", "green", 
  "black", "white", "blue", "yellow", "red", "orange", "purple", "brown",
  "happy", "quiet", "brave", "calm", "proud", "swift", "clever", "kind",
  "small", "large", "heavy", "light", "crisp", "fresh", "sweet", "spicy",
  "summer", "winter", "spring", "autumn", "forest", "mountain", "valley",
  "tiger", "eagle", "bear", "wolf", "fox", "deer", "rabbit", "turtle"
];

export function generateMemorablePassphrase(wordCount = 3) {
  const phrase = [];
  for (let i = 0; i < wordCount; i++) {
    const range = 0x1_0000_0000;
    const max = Math.floor(range / words.length) * words.length;
    const samples = new Uint32Array(1);
    let value = max;
    while (value >= max) {
      crypto.getRandomValues(samples);
      value = samples[0];
    }
    const randomIndex = value % words.length;
    phrase.push(words[randomIndex]);
  }
  return phrase.join('-');
}
