import {hairFinish} from "./whale_ink.mjs"
import {prepareVrmWhale} from "./prepare_vrm_whale.mjs"
import {sculpt,irisPalette} from "./whale_sculpt.mjs"

// Never replace the installed portrait or its asset hash during art review.
prepareVrmWhale({sculpt,irisPalette,hairFinish,desktop:true,outPath:"build/portraits/whale-study.glb",hashPath:null})
