// The bridge can observe overlapping sockets from the same headset IP.
export const connectionKey = event => event.connectionId ?? event.peer

export function updateClients(clients, event) {
  const key = connectionKey(event)
  if (event.type === "offline") {
    const next = {...clients}
    delete next[key]
    return next
  }
  return {...clients, [key]:event.peer}
}

export function offlineTasks(tasks, event) {
  return tasks.map(task => (task.status === "running" || task.status === "awaiting_approval") && connectionKey(task) === connectionKey(event)
    ? {...task, status:"unknown"} : task)
}

export function approvalQueue(queue, event) {
  if (event.type === "starting" || event.type === "stopped") return []
  if (event.type === "approval_end") return queue.filter(item => item.id !== event.id)
  if (event.type === "approval" && !queue.some(item => item.id === event.id)) return [...queue,event]
  return queue
}

export function pairQueue(queue, event) {
  if (event.type === "starting" || event.type === "stopped") return []
  if (event.type === "pair_request_end") return queue.filter(item => item.id !== event.id)
  if (event.type === "pair_request" && !queue.some(item => item.id === event.id)) return [...queue,event]
  return queue
}

export function matchesMemoryContext(current, event) {
  if (!current || !event) return false
  if ((event.deviceId ?? "") !== (current.deviceId ?? "")) return false
  if (event.character !== current.character) return false
  if (event.reqId != null && current.reqId != null && event.reqId < current.reqId) return false
  return true
}

export function reduceCodexState(state, event) {
  const prev = state || {online:false, info:null, checking:false, reqId:0}
  if (!event) return prev
  switch (event.type) {
    case "starting":
    case "stopped":
      return {online:false, info:null, checking:false, reqId:(prev.reqId || 0) + 1}
    case "listening":
      return {online:true, info:event.codexInfo || null, checking:false, reqId:(prev.reqId || 0) + 1}
    case "check_codex_start":
      return {...prev, checking:true, reqId:event.reqId ?? ((prev.reqId || 0) + 1)}
    case "codex_info":
      if (!prev.online) return prev
      if (event.reqId != null && prev.reqId != null && event.reqId < prev.reqId) return prev
      return {...prev, info:event.info || null, checking:false}
    default:
      return prev
  }
}

export function connectionSummary({service, connected, peers = [], pairPendingCount = 0, pendingCount = 0}) {
  const type = service?.type || "stopped"
  const address = String(service?.address || "")
  const isLoopbackPreview = /^wss?:\/\/(?:127\.0\.0\.1|localhost|\[?::1\]?)(?::|\/|$)/i.test(address)
  if (type === "starting") {
    return {headline:"正在启动", detail:"正在检查网络并载入本地模型…", nextStep:"等待服务启动完成。", isLoopbackPreview:false}
  }
  if (type !== "listening") {
    return {headline:"服务已停止", detail:"启动后即可在头显中连接这台电脑。", nextStep:"点击「启动服务」。", isLoopbackPreview:false}
  }
  if (isLoopbackPreview) {
    return {
      headline:"本机回环预览",
      detail:"当前为本机回环预览地址，不可填入独立头显。",
      nextStep:"正式连接请在局域网环境启动服务。",
      isLoopbackPreview:true,
    }
  }
  if (pairPendingCount > 0) {
    return {
      headline:"待核对配对码",
      detail:`有 ${pairPendingCount} 台新设备请求配对。`,
      nextStep:"在上方核对 6 位配对码并同意配对。",
      isLoopbackPreview:false,
    }
  }
  if (!connected) {
    return {
      headline:"等待头显连接",
      detail:"服务已在局域网监听。",
      nextStep:"在同一局域网的头显连接栏输入下方地址。",
      isLoopbackPreview:false,
    }
  }
  if (pendingCount > 0) {
    return {
      headline:"已连接 · 待审批操作",
      detail:peers.join(" · "),
      nextStep:`在上方核对并审批 ${pendingCount} 项待确认的电脑操作。`,
      isLoopbackPreview:false,
    }
  }
  return {
    headline:"已连接头显",
    detail:peers.join(" · "),
    nextStep:"头显已连接，可直接语音对话或发起任务。",
    isLoopbackPreview:false,
  }
}

export function timingProgress({recordedCount,ackCount,pendingCount}){
  const parts=[`已标记 ${recordedCount} 句`]
  if(ackCount==null||pendingCount==null)return parts[0]
  parts.push(`收到播放回执 ${ackCount} 句`)
  const missing=recordedCount-ackCount-pendingCount
  if(missing>0)parts.push(`缺少回执 ${missing} 句`)
  if(pendingCount>0)parts.push(`等待回执 ${pendingCount} 句，建议稍后再导出或关闭。`)
  return parts.join(" · ")
}
