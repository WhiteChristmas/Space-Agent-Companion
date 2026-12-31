// Bake joint offsets in degrees into the study. Delays are seconds, independent
// of export sample rate. Integer harmonics keep velocity continuous on wrap.
export function conversationOffsets(name,u,duration){
  const wave=(delay=0,n=1)=>Math.sin(2*Math.PI*n*(u-delay/duration))
  const pulse=(centre,width)=>{
    const d=Math.abs(u-centre)
    return d>=width?0:(1+Math.cos(Math.PI*d/width))/2
  }
  if(name==="idle"){
    const drift=wave(.16)+.28*wave(.4,2)
    return {
      spine:[0,.85*wave(),.65*wave(.1)],chest:[0,-.45*wave(.12),-.4*wave(.22)],
      neck:[.4*wave(.12),.55*drift,0],head:[1.1*wave(.21),1.8*drift,1.5+2*wave(.27)],
      lArmL:[1.5*wave(.14),0,.45*wave(.16)],lArmR:[-1.1*wave(.25),0,.3*wave(.28)],
      handL:[0,1.6*wave(.25),1.2*wave(.29)],handR:[0,-1.3*wave(.34),.9*wave(.38)]
    }
  }
  if(name==="listen"){
    const lean=pulse(.3,.29),nod=pulse(.38,.16)-.4*pulse(.54,.15)
    return {
      spine:[3+1.6*lean,1.4*wave(),-.9*lean],neck:[1.1*lean,0,1.4*lean],
      head:[2+2.6*nod,1.6*wave(.14),3+2*pulse(.42,.35)],
      shL:[0,0,.9*lean],shR:[0,0,-.6*pulse(.36,.28)],
      uArmL:[-2+1.2*wave(.1),0,-1.5],uArmR:[2-.9*wave(.18),0,3.5],
      lArmL:[-12-3*pulse(.39,.3),0,-4],lArmR:[-7+1.6*wave(.25),0,3],
      handL:[0,2*wave(.32),2*pulse(.46,.31)],handR:[0,1.8*wave(.35),0]
    }
  }
  if(name==="talk"){
    // Two unequal accents follow the eyebrow beats in conversationFace.
    const beat=t=>pulse(.23+t,.2)+.52*pulse(.72+t,.18)
    return {
      spine:[1.4*wave(),2.4*wave(.04),.8*wave(.09)],
      chest:[-.9*beat(0),.8*wave(.07),0],neck:[.9*beat(.02),0,0],
      head:[3.2*beat(.06)-1,2.6*wave(.14),1.7*wave(.18)],
      shL:[0,0,1.8*beat(-.03)],shR:[0,0,-1.1*pulse(.66,.22)],
      uArmL:[-9+5*wave(.05),0,-3],lArmL:[-46-10*wave(.12),10,-13],
      uArmR:[1-3.5*wave(.16),0,3],lArmR:[-12+7*wave(.23),-4,4],
      handL:[-4*wave(.20),5*wave(.21),3*beat(.09)],
      handR:[2.8*wave(.31),-3*wave(.32),-2*pulse(.8,.18)]
    }
  }
  throw Error("Unknown conversation clip: "+name)
}
