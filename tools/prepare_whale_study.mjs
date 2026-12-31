import {prepareVrmWhale} from "./prepare_vrm_whale.mjs"
import {sculpt} from "./whale_sculpt.mjs"

// Never replace the installed portrait or its asset hash during art review.
prepareVrmWhale({sculpt,desktop:true,outPath:"build/portraits/whale-study.glb",hashPath:null})
