import { defineCollection } from 'astro:content';
import { docsSchema } from '@astrojs/starlight/schema';
import { glob } from 'astro/loaders';

export const collections = {
  docs: defineCollection({
    // Internal documentation stays in ../internal so repository references and
    // GitHub links remain stable while this site owns the rendered routes.
    loader: glob({
      pattern: '**/*.md',
      base: '../internal',
      generateId: ({ entry, data }) => {
        if (typeof data.slug === 'string' && data.slug.trim()) {
          const slug = data.slug.trim().replace(/^\/+|\/+$/g, '');
          return slug || 'index';
        }
        return entry.replace(/\.md$/, '').replace(/(^|\/)README$/, '$1index');
      },
    }),
    schema: docsSchema(),
  }),
};
