const habits=["tailGreeting","curiousLean","slowBlink","shiftWeight","peek","tiptoe","bashfulTurn","offerHands","sway","doubleWave","airHeart","yawn","stretch"]
export function whaleRest(clips,round){
  if(clips.has("sitSeiza")&&round%4===0)return "sitSeiza"
  const available=habits.filter(name=>clips.has(name))
  if(!available.length)return null
  const index=clips.has("sitSeiza")?round-1-Math.floor(round/4):round
  return available[index%available.length]
}
export function whaleTouch(x,y){
  if(y>=-.48&&y<=-.25&&Math.abs(x)<=.13)return "wink"
  if(y>=-.24&&y<=-.12&&Math.abs(x)>=.07&&Math.abs(x)<=.18)return "shy"
  if(y>=-.12&&y<=.09&&Math.abs(x)>=.145&&Math.abs(x)<=.28)return "hello"
  return null
}
export function glance(seconds){
  const t=seconds%11
  return t>=2.75&&t<=3.35 ? .22 : t>=7.35&&t<=8.25 ? -.26 : 0
}
