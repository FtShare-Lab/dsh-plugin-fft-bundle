import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FTSHARE_KEY_APPLY_URL,
  FTSHARE_KEY_REQUIRED_MESSAGE,
  FTSHARE_KEY_REQUIRED_REPLY,
} from '@dsh-ft/dsh-fft-ftshare/contract'
import { FTSHARE_API_KEY_APPLY_URL } from '@dsh-ft/dsh-fft-settings/contract'

test('blocked chat guidance uses the same official Key application URL as Settings', () => {
  assert.equal(FTSHARE_KEY_APPLY_URL, FTSHARE_API_KEY_APPLY_URL)
  assert.equal(FTSHARE_KEY_APPLY_URL, 'https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh')
  assert.ok(FTSHARE_KEY_REQUIRED_REPLY.startsWith(`${FTSHARE_KEY_REQUIRED_MESSAGE}\n\n`))
  assert.ok(FTSHARE_KEY_REQUIRED_REPLY.includes(`[获取 FtShare Key](${FTSHARE_KEY_APPLY_URL})`))
  assert.ok(FTSHARE_KEY_REQUIRED_REPLY.includes('DSH「设置 → 金融终端」粘贴并保存'))
  assert.ok(!FTSHARE_KEY_REQUIRED_REPLY.includes('暂时无法读取 FtShare Key'))
})
