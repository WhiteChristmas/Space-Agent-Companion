"""Original whale and dragon companions, in the shared Y-up animation rig."""
from companion_props import oval


def shapes(character):
    whale = character == "whale"
    ink, milk, peach = (.016,.025,.072), (.93,.98,1), (1,.73,.57)
    mint, gold, pink = (.035,.74,.54), (1,.56,.1), (1,.27,.32)
    main = (.035,.17,.88) if whale else (.012,.18,.18)
    light = (.12,.73,1) if whale else mint
    hair = (.014,.045,.24) if whale else (.66,.93,.88)
    def bead(j, x,y,z, w,h,d, color, tilt=0):
        return j, oval((x,y,z), (w,h,d), color, tilt)
    head, body = "head.", "chest."
    yield bead(body,0,2.38,0, .91,1.19,.65, main)
    yield bead(body,0,1.65,0, 1.02,.47,.73, milk if whale else ink)
    yield bead(body,0,1.85,0, 1.01,.40,.74, main)
    yield bead(body,0,2.44,.46, .63,.93,.25, milk if whale else ink)
    yield bead(body,0,3.2,.1, .84,.33,.73, light)
    yield bead(body,0,2.97,.78, .18,.2,.1, gold)
    yield bead(body,0,2.98,.86, .11,.13,.05, light)
    yield bead(head,0,4.32,-.22, 1.24,1.29,1.07, main if whale else hair)
    yield bead(head,0,4.24,.29, 1.06,1.01,.86, peach)
    yield bead(head,0,5.09,.41, 1.05,.57,.71, main if whale else hair)
    yield bead("jaw.",0,4.00,1.13, .124,.028,.038, ink)
    for side,s in (("L",-1),("R",1)):
        arm,leg = "arm."+side,"leg."+side
        if whale:
            yield bead(arm,1.03*s,2.78,.26,.34,.74,.37,main,.35*s)
            yield bead(arm,1.23*s,2.33,.34,.34,.17,.37,light,.35*s)
            yield bead(arm,1.31*s,2.10,.38,.25,.30,.28,peach)
        else:
            # The arm solver rotates each segment from local +Y at the shoulder.
            from naiwa_limbs import SHOULDER, UPPER, LOWER, capsule
            x,y,z = SHOULDER * [s,1,1]
            for part,length,r0,r1 in (("arm",UPPER,.275,.215),("elbow",LOWER-.12,.225,.18)):
                vertices,faces = capsule(length,r0,r1)
                yield part+"."+side, (vertices+[x,y,z],faces,main)
            yield bead("elbow."+side,x,y+LOWER-.16,z,.24,.12,.24,light)
            yield bead("hand."+side,x,y+.12,z,.205,.28,.19,peach)
            yield bead("hand."+side,x-.16*s,y+.08,z+.08,.10,.15,.10,peach)
        yield bead(leg,.48*s,1.02,0,.33,.69,.36,ink)
        yield bead(leg,.48*s,.56,0,.36,.16,.39,light)
        yield bead("foot."+side,.5*s,.28,.12,.45,.29,.59,main)
        yield bead("foot."+side,.5*s,.14,.14,.46,.14,.6,milk)
        # Eye details share the eyelid transform for synchronized blinks, while
        # iris and catchlights ride the child pupil bone for gaze linkage.
        eye="eye."+side
        pupil="pupil."+side
        yield bead(eye,.43*s,4.32,1.075,.177,.263,.085,ink)
        yield bead(pupil,.43*s,4.235,1.134,.122,.14,.034,light)
        yield bead(pupil,.43*s-.046,4.416,1.155,.063,.072,.028,milk)
        yield bead(pupil,.48*s,4.21,1.165,.027,.031,.012,milk)
        yield bead(head,.698*s,4.05,.947,.155,.065,.045,pink)
        yield bead(head,.92*s,4.30,.65,.24,.72,.33,hair,-.15*s)
        yield bead(head,.50*s,4.93,.934,.56,.28,.203,hair,-.47*s)
        yield bead(head,1.04*s,3.79,.74,.11,.16,.09,gold)
        if whale:
            # Whale hood with a pale rim, side fins and a split fluke.
            yield bead(head,.73*s,5.20,.88,.076,.096,.046,ink)
            yield bead(head,.74*s,5.23,.921,.025,.028,.015,milk)
            yield bead(head,1.27*s,4.67,0,.49,.19,.32,main,-.47*s)
            yield bead(head,.30*s,5.73,-.21,.45,.2,.2,light,.52*s)
            yield bead(head,.87*s,4.96,.71,.29,.13,.32,milk,-.58*s)
            for k in range(3):
                yield bead(body,s*(.84-.09*k),1.86,.48+.07*k,.047,.047,.045,light)
        else:
            # Curved, gold-tipped horns, long twin locks and folded wings.
            yield bead("lock."+side,.99*s,3.34,-.51,.39,1.35,.53,hair,.15*s)
            yield bead(head,.91*s,5.28,0,.24,.54,.27,main,-.46*s)
            yield bead(head,1.09*s,5.68,.01,.159,.31,.174,gold,.12*s)
            yield bead(head,1.18*s,4.40,.28,.42,.15,.18,peach,.44*s)
            wing = "wing."+side
            for k in range(3):
                yield bead(wing,s*(1.54-.11*k),3.02-.335*k,-.83,.30,1.24-.15*k,.19,
                           light if k==1 else main,-(.9+.24*k)*s)
            yield bead(wing,2.48*s,3.77,-.83,.125,.23,.13,gold,-.9*s)
            yield bead(head,.13*s,5.1,1.08,.053,.20,.055,gold,-.72*s)
    if whale:
        # Curved ahoge above the hood plus rear whale tail with a split fluke.
        yield bead(head,.05,5.88,.08,.11,.24,.10,main,-.32)
        yield bead(head,.24,6.10,.08,.24,.10,.10,light,.58)
        yield bead(body,.68,1.52,-.72,.68,.24,.30,main,.28)
        yield bead(body,1.34,1.88,-.74,.28,.34,.22,main,-.45)
        yield bead(body,1.62,2.14,-.74,.32,.14,.18,main,-.72)
        yield bead(body,1.42,2.24,-.74,.14,.30,.18,light,.42)
    else:
        yield bead(head,0,4.96,1.143,.11,.16,.066,mint)
        yield bead("tail.",.97,1.39,-.69,.98,.23,.27,main,.21)
        yield bead("tip.",1.80,1.83,-.69,.21,.51,.23,main,-.3)
        yield bead("tip.",1.96,2.26,-.69,.19,.29,.20,gold,-.5)
