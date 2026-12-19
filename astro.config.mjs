// @ts-check
import { defineConfig } from 'astro/config';

// 在 GitHub Actions 里自动推断 GitHub Pages 地址：
//   仓库 <用户>/<仓库名>          -> https://<用户>.github.io/<仓库名>/
//   仓库 <用户>/<用户>.github.io  -> https://<用户>.github.io/
// 本地开发时 base 为 /
const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');

export default defineConfig({
  site: owner ? `https://${owner.toLowerCase()}.github.io` : 'http://localhost:4321',
  base: repo && !repo.endsWith('.github.io') ? `/${repo}` : '/',
  trailingSlash: 'always',
});
