"""V53. Keep the greeting fold, seated drape and tail in their own shape keys."""

import json

import bpy

import whale_fold53
import whale_hem53
import whale_tail53


def fit():
    changes = dict(fold=whale_fold53.apply(), hem=whale_hem53.apply(), tail=whale_tail53.apply())
    bpy.context.scene["v53_cloth"] = json.dumps(changes, sort_keys=True)


def bake(src):
    # V43 and V50 already read the final shape keys, including their normals.
    changes = json.loads(bpy.context.scene["v53_cloth"])
    assert set(changes) == {"fold", "hem", "tail"}
    src.extras["clothRefinement"] = changes


def verify():
    # The previous passes leave sitSeiza active. Check the sitting pose after
    # the temporary greeting switch to catch a leaked key or action slot.
    return dict(fold=whale_fold53.verify(), hem=whale_hem53.verify(), tail=whale_tail53.verify())
