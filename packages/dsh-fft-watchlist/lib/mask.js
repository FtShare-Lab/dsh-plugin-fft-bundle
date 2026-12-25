/**
 * Hide K-line's watchlist tools from the model while the bundle watchlist owns
 * the tool surface in every session preset. The restriction is applied to each
 * agent's own layer so it disappears with that agent and never changes the
 * K-line client itself.
 */
export const name = '@dsh-ft/dsh-fft-watchlist/mask'

export const MASKED_KLINE_TOOLS = ['get_watchlist', 'save_watchlist']

export function publicToolName(tool) {
  return `mcp__dsh-kline__${tool}`
}

export function maskPlan(visible) {
  const names = new Set(visible)
  return MASKED_KLINE_TOOLS.map(publicToolName).filter(name => names.has(name))
}

export function apply(ctx) {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('dsh-fft-watchlist-mask') : console
  const live = new Set()
  const applyMask = agent => {
    try {
      const deny = maskPlan(agent.ctx.tools.getAll(agent).map(tool => tool.name))
      if (deny.length === 0) return
      agent.ctx.tools.restrict({ deny })
      logger.info?.('watchlist.kline_tools_masked', { tools: deny.join(',') })
    } catch (error) {
      logger.warn?.('watchlist.mask_failed', { message: error instanceof Error ? error.message : String(error) })
    }
  }
  ctx.on('agent/created', ({ agent }) => {
    live.add(agent)
    agent.ctx.effect?.(() => () => { live.delete(agent) })
    applyMask(agent)
  })
  ctx.on('tools/change', () => {
    for (const agent of live) applyMask(agent)
  })
}
