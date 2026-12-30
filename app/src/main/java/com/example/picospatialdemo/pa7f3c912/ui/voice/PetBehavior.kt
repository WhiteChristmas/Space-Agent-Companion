package com.example.picospatialdemo.pa7f3c912.ui.voice

/** Local captions only. Naiwa uses its bundled audio instead. */
internal fun CompanionRole.tapResponses() = when (this) {
    CompanionRole.NAIWA -> emptyList()
    CompanionRole.WHALE -> listOf(
        "我是鲸，不是大肥鱼！" to PetMove.shake,
        "咕噜……事已至此，先吃碗白米饭？" to PetMove.wave,
    )
    CompanionRole.DRAGON -> listOf(
        "翅膀只是伸个懒腰，才没在等你。" to PetMove.fly,
        "尾巴在摇？那是实验误差。" to PetMove.shy,
        "今天的研究课题是……怎么让你开心一点。" to PetMove.think,
    )
}

/** Local, short-lived reactions. Never retain transcripts or infer a long-term user profile. */
enum class Feeling(val label: String, val response: PetMove?) {
    CALM("自在", null),
    BASHFUL("有点害羞", PetMove.shy),
    CARING("想抱抱你", PetMove.hug),
    DELIGHTED("开心", PetMove.cheer),
    RELIEVED("有成就感", PetMove.proud),
    PUZZLED("有点困惑", PetMove.puzzle);

    companion object {
        fun fromSpeech(text: String): Feeling {
            val trimmed = text.trim()
            val stripped = trimmed
                .removePrefix("DeepSeek 大肥鱼")
                .removePrefix("蓝色大肥鱼")
                .removePrefix("大肥鱼")
                .removePrefix("鲸鱼娘")
                .removePrefix("小鲸鱼")
                .removePrefix("GPT 龙娘")
                .removePrefix("龙娘")
                .removePrefix(VoiceUiState.DEFAULT_CHARACTER)
                .trim('，', '。', ' ', '！', '!', '~', '～', ',')
            val cue = stripped.ifEmpty { trimmed.trim('，', '。', ' ', '！', '!', '~', '～', ',') }
            return when {
                cue in listOf("真棒", "你真棒", "你好可爱", "你真可爱", "好可爱", "你太厉害了", "夸夸你",
                    "大肥鱼", "蓝色大肥鱼", "肥鱼", "你好胖", "胖鱼") -> BASHFUL
                cue in listOf("我好累", "我今天好累", "我有点难过", "我好难过", "今天好累", "我不开心") -> CARING
                cue in listOf("我成功了", "我做到了", "我好开心", "太好了", "终于搞定了") -> DELIGHTED
                else -> CALM
            }
        }
    }
}

/** Choose one non-repeating move for animated avatars; return null for static ones. */
internal fun chooseNonRepeatingMove(
    candidates: List<PetMove>,
    recent: List<PetMove>,
    hasMotion: Boolean = true,
): PetMove? {
    if (!hasMotion || candidates.isEmpty()) return null
    return candidates.firstOrNull { it !in recent }
        ?: recent.firstOrNull { it in candidates }
        ?: candidates.first()
}

/** Choose one body gesture. The audio layer independently drives the jaw. */
internal fun reaction(
    feeling: Feeling, style: IdleStyle, requested: String?, speaking: Boolean, resting: Boolean,
): PetMove? = when {
    requested != null -> PetMove.entries.find { it.name == requested }
    style == IdleStyle.QUIET || (!speaking && !resting) -> null
    else -> feeling.response
}

/** Resolve one rest cycle at a time so long pauses don't require a polling job. */
internal fun idleCycle(style: IdleStyle, feeling: Feeling, elapsedMs: Long): List<Pair<String, Long>> {
    val breath = "idle" to 7200L
    fun PetMove.clip() = name to ms
    return when {
        style == IdleStyle.QUIET -> listOf(breath)
        feeling == Feeling.CARING -> listOf(breath, PetMove.nod.clip(), breath, PetMove.listen.clip())
        feeling == Feeling.PUZZLED -> listOf(breath, PetMove.think.clip(), breath)
        elapsedMs >= 360_000 -> listOf(breath, breath, PetMove.sleep.clip(), breath, PetMove.stretch.clip())
        elapsedMs >= 120_000 -> listOf(breath, PetMove.peek.clip(), breath, PetMove.rub.clip(),
            breath, if (style == IdleStyle.PLAYFUL) PetMove.wave.clip() else PetMove.wink.clip())
        feeling == Feeling.DELIGHTED || feeling == Feeling.RELIEVED -> IdleStyle.PLAYFUL.cycle()
        else -> style.cycle()
    }
}

internal fun CompanionRole.landingMove() = when (this) {
    CompanionRole.NAIWA -> PetMove.surprise
    CompanionRole.WHALE -> PetMove.sway
    CompanionRole.DRAGON -> PetMove.proud
}

private val habits = mapOf(
    CompanionRole.NAIWA to listOf(PetMove.pat, PetMove.sway, PetMove.rub, PetMove.wink,
        PetMove.jump, PetMove.peek, PetMove.stretch, PetMove.march, PetMove.cheer),
    CompanionRole.WHALE to listOf(PetMove.peek, PetMove.puzzle, PetMove.sway, PetMove.shy,
        PetMove.wink, PetMove.stretch, PetMove.think, PetMove.wave, PetMove.shrug),
    CompanionRole.DRAGON to listOf(PetMove.stretch, PetMove.proud, PetMove.fly, PetMove.shy,
        PetMove.peek, PetMove.nod, PetMove.salute, PetMove.think, PetMove.bow),
)

/** One short routine per cycle. The rig keeps its own breathing between gestures. */
// Private VRM clips stay out of the command and gesture UI.
private val whaleHabits = listOf(
    "tailGreeting" to 2600L, "curiousLean" to 3200L, "slowBlink" to 2400L,
    "shiftWeight" to 4200L, "peek" to 3400L, "tiptoe" to 2800L,
    "bashfulTurn" to 3000L, "offerHands" to 3000L, "sway" to 2300L,
    "doubleWave" to 2800L, "airHeart" to 3600L, "yawn" to 3800L, "stretch" to 3100L,
)

internal fun CompanionRole.restRoutine(
    style: IdleStyle, feeling: Feeling, elapsedMs: Long, round: Int, clips: Set<String>,
    newReaction: Boolean = false,
): List<Pair<String, Long>> {
    val quiet = listOf("idle" to 7200L)
    if (style == IdleStyle.QUIET) return quiet
    // The idle rotation persists across conversations, but a mood response belongs to one turn.
    if (this == CompanionRole.WHALE && newReaction && elapsedMs < 360_000L) {
        val followUp = when (feeling) {
            Feeling.CALM -> null
            Feeling.CARING -> "offerHands"
            Feeling.BASHFUL -> "bashfulTurn"
            Feeling.PUZZLED -> "curiousLean"
            Feeling.DELIGHTED -> "airHeart"
            Feeling.RELIEVED -> "tailGreeting"
        }
        whaleHabits.firstOrNull { it.first == followUp && it.first in clips }?.let {
            return listOf("idle" to 2300L, it)
        }
    }
    if (feeling == Feeling.CARING || feeling == Feeling.PUZZLED || elapsedMs >= 360_000L) {
        return idleCycle(style, feeling, elapsedMs).filter { it.first in clips }.ifEmpty { quiet }
    }
    val lively = style == IdleStyle.PLAYFUL || feeling == Feeling.DELIGHTED || feeling == Feeling.RELIEVED
    if (this == CompanionRole.WHALE && "sitSeiza" in clips && round % 4 == 0) {
        return listOf("idle" to 2200L, "sitSeiza" to 10000L)
    }
    if (this == CompanionRole.WHALE && "tailGreeting" in clips) {
        val cycle = whaleHabits.filter { it.first in clips }
        // Skip the rounds reserved for seated rest without skipping a habit.
        val index = if ("sitSeiza" in clips) round - round / 4 - 1 else round
        val pause = if (lively) 2300L else if (elapsedMs > 120_000L) 8000L else 4500L
        return listOf("idle" to pause, cycle[index.mod(cycle.size)])
    }
    val moves = habits.getValue(this).filter { it.name in clips }
    if (moves.isEmpty()) return quiet
    val count = if (lively && moves.size > 1) 2 else 1
    val pause = when {
        elapsedMs >= 120_000 -> 7400L
        lively -> 2000L
        round == 0 -> 2600L
        else -> 3800L + (round % 4) * 550L
    }
    return buildList {
        add("idle" to pause)
        repeat(count) { i ->
            val move = moves[(round * count + i) % moves.size]
            add(move.name to move.ms)
        }
    }
}
