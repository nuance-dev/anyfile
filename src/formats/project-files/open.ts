import type { Open } from '../../core/types.ts';
import type { Reader } from './kit.ts';

const LOCKS = 'npm-lock yarn-lock pnpm-lock bun-lock deno-lock cargo-lock poetry-lock uv-lock pdm-lock pipfile-lock requirements gemfile-lock composer-lock go-sum nuget-lock podfile-lock swift-resolved cartfile-resolved mix-lock pubspec-lock flake-lock gradle-lock terraform-lock renv-lock julia-manifest helm-lock';
const HOMES: [string, () => Promise<{ default: Reader }>][] = [
  [LOCKS, () => import('./locks.ts')],
  ['package-json composer-json cargo-toml pyproject pubspec conda-env go-mod maven-pom helm-chart-yaml', () => import('./manifest.ts')],
  ['git-bundle git-pack git-pack-index git-index git-object gitignore gitattributes gitconfig gitmodules codeowners editorconfig', () => import('./git.ts')],
  ['pbxproj xcscheme xcworkspace xcconfig vs-solution vs-solution-xml vs-filter csproj vbproj fsproj vcxproj vcproj msbuild nuget-packages', () => import('./projects.ts')],
  ['ios-storyboard xib', () => import('./screens.ts')],
  ['assets-car asset-set', () => import('./assets.ts')],
  ['vim-swap ctags etags', () => import('./vim.ts')],
  ['lcov cobertura jacoco clover opencover go-cover istanbul coverage-py', () => import('./coverage.ts')],
  ['junit vs-test-results nunit xunit tap cucumber jest-results robot-output jmeter sarif checkstyle pmd-results cppcheck android-lint', () => import('./results.ts')],
  ['openapi swagger asyncapi openrpc postman postman-env insomnia bruno http-requests raml wadl api-blueprint soapui', () => import('./api.ts')],
  ['graphql graphql-introspection proto', () => import('./schemas.ts')],
  ['tfstate kubernetes helm-chart compose github-workflow github-action gitlab-ci circleci azure-pipelines bitbucket-pipelines travis ansible cloudformation arm-template serverless', () => import('./cloud.ts')],
  ['code-workspace code-snippets vscode-theme sublime-scheme sublime-snippet sublime-project sublime-keymap tmtheme tmlanguage icls xccolortheme itermcolors mac-terminal windows-terminal', () => import('./editors.ts')],
  ['alfred-workflow alfred-snippets shortcut automator keyboard-maestro karabiner tasker node-red n8n home-assistant home-dashboard', () => import('./automations.ts')],
];
const open: Open = async (id, input) => { const h = HOMES.find(([ids]) => ids.split(' ').includes(id)); if (!h) throw new Error('unknown'); return (await h[1]()).default(id, input); };
export default open;
