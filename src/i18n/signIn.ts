// Only these fixed identifiers may cross the OAuth redirect. Never echo provider data.
export const signInErrors = {
  expired: ['登录过期，请返回首页重试', 'Sign-in expired. Return to the home page and try again.'],
  failed: ['登录未成功', 'Sign-in failed.'],
  identity: ['身份验证失败', 'Authentication failed.'],
  unverified: ['需要已验证的 Google 邮箱', 'A verified Google email is required.'],
  googleAdmin: [
    '仅限管理员使用 Google 登录。成员请使用邀请链接。',
    'Only admins can sign in with Google. Members should use their invitation link.',
  ],
  githubAdmin: [
    '仅限管理员使用 GitHub 登录。成员请使用邀请链接。',
    'Only admins can sign in with GitHub. Members should use their invitation link.',
  ],
} as const
