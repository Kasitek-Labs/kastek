import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import { remarkInternalDocs } from './src/lib/remark.mjs';
import { sidebar } from './src/lib/sidebar.mjs';

export default defineConfig({
  site: 'https://internal-docs.kasitek.co.za',
  markdown: {
    processor: unified({ remarkPlugins: [remarkInternalDocs] }),
  },
  integrations: [
    starlight({
      title: 'KasiTek Labs',
      description: 'Internal engineering documentation for KasiTek Labs.',
      favicon: '/favicon.svg',
      customCss: ['./src/styles/custom.css'],
      components: {
        SiteTitle: './src/components/SiteTitle.astro',
      },
      sidebar,
      credits: false,
      expressiveCode: {
        themes: ['github-light', 'github-dark'],
      },
      head: [
        { tag: 'meta', attrs: { name: 'theme-color', content: '#182b25' } },
      ],
    }),
  ],
});
