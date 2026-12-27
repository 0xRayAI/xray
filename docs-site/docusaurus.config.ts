import { themes as prismThemes } from 'prism-react-renderer';
import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'xray',
  tagline: '0xRay 4.2 — a suit that survives the context window. Three-subsystem autonomous engine. The suit is the wear.',
  favicon: 'img/favicon.png',
  url: 'https://docs.0xray.dev',
  baseUrl: '/',
  organizationName: '0xRayAI',
  projectName: 'xray',
  onBrokenLinks: 'throw',
  onBrokenMarkdownLinks: 'throw',
  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/0xRayAI/xray/tree/main/docs-site/',
          routeBasePath: 'docs',
          exclude: [
            'archive/**',
            '**/*.json',
            '**/*.yml',
            'BRAND.md',
          ],
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],
  markdown: {
    format: 'detect',
  },
  plugins: [
    function earnPromptRaw() {
      return {
        name: 'earn-prompt-raw',
        configureWebpack() {
          return {
            module: {
              rules: [
                {
                  test: /one-click\.txt$/,
                  type: 'asset/source',
                },
              ],
            },
          };
        },
      };
    },
  ],
  themeConfig: {
    image: 'img/social-card.png',
    colorMode: {
      defaultMode: 'dark',
      disableSwitch: false,
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: 'xray',
      logo: {
        alt: 'xray Logo',
        src: 'img/logo.jpg',
      },
      items: [
        {
          to: '/docs/',
          label: 'Docs',
          position: 'left',
        },
        {
          to: '/earn',
          label: 'Earn',
          position: 'left',
        },
        {
          to: '/near/reference',
          label: 'NEAR',
          position: 'left',
        },
        {
          href: 'https://github.com/0xRayAI/xray',
          label: 'GitHub',
          position: 'right',
        },
        {
          href: 'https://www.npmjs.com/package/0xray',
          label: 'npm',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            { label: 'Documentation', to: '/docs/' },
            { label: 'GitHub', href: 'https://github.com/0xRayAI/xray' },
          ],
        },
        {
          title: 'Community',
          items: [
            { label: 'GitHub', href: 'https://github.com/0xRayAI/xray' },
            { label: 'npm', href: 'https://www.npmjs.com/package/0xray' },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} xray. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'typescript', 'json'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
