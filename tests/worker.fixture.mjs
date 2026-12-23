import { Workspace as TeamWorkspace } from '../worker/index'
export { default } from '../worker/index'

// Only Miniflare loads this entry point. Let the runtime deliver the real alarm without a ten-minute wait.
export class Workspace extends TeamWorkspace {
  scheduledAt() {
    return this.ctx.storage.getAlarm()
  }
  async advanceAlarm() {
    if ((await this.scheduledAt()) === null) throw Error('No archive scheduled')
    await this.ctx.storage.setAlarm(Date.now())
  }
}
