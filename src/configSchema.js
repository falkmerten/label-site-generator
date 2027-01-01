'use strict'

/**
 * JSON Schema for content/config.json (draft-07 compatible structure).
 *
 * Defines the unified configuration format for Label Site Generator v5.
 * Used by configValidator.js for startup validation.
 *
 * Key ordering is deterministic for consistent diffs:
 * site, artists, compilations, newsletter
 */
const CONFIG_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['site', 'source', 'artists'],
  properties: {
    site: {
      type: 'object',
      required: ['name', 'mode'],
      properties: {
        name: {
          type: 'string'
        },
        url: {
          type: ['string', 'null']
        },
        mode: {
          type: 'string',
          enum: ['label', 'artist']
        },
        theme: {
          type: 'string',
          default: 'standard'
        },
        template: {
          type: ['string', 'null']
        }
      }
    },
    source: {
      type: 'object',
      required: ['primary'],
      properties: {
        primary: {
          type: 'string',
          enum: ['bandcamp', 'archive.org', 'archive', 'spotify']
        },
        url: {
          type: 'string'
        },
        collection: {
          type: 'string',
          description: 'Internet Archive collection identifier'
        },
        archiveMode: {
          type: 'string',
          enum: ['secondary', 'archive'],
          description: 'Bandcamp site + IA collection: secondary (merge, default) or archive (fill gaps only)'
        },
        ccOnly: {
          type: 'boolean',
          description: 'Only include Creative Commons licensed releases (IA mode)'
        },
        enrichment: {
          type: 'array',
          items: { type: 'string', enum: ['spotify', 'songlink', 'youtubeMusic', 'lastfm', 'itunes', 'deezer', 'tidal', 'discogs'] },
          description: 'Which enrichment sources to enable (default: all for bandcamp, lastfm-only for archive.org). "songlink" is still accepted so older configs validate, but it does nothing (LSG-175)'
        },
        accountType: {
          type: 'string',
          enum: ['label', 'artist']
        },
        detection: {
          type: 'string'
        },
        confidence: {
          type: 'string',
          enum: ['high', 'medium', 'low']
        }
      }
    },
    artists: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        required: ['name'],
        properties: {
          name: {
            type: 'string'
          },
          enabled: {
            type: 'boolean',
            default: true
          },
          source: {
            type: 'string',
            // 'extra' is deprecated but still accepted for backward compat (mapped to 'bandcamp')
            enum: ['bandcamp', 'extra', 'archive', 'spotify']
          },
          exclude: {
            type: 'boolean',
            default: false
          },
          excludeAlbums: {
            type: 'array',
            items: {
              type: 'string'
            }
          },
          bandcampUrl: {
            type: ['string', 'null']
          },
          links: {
            type: 'object',
            properties: {
              spotify: {
                type: ['string', 'null']
              },
              bandcamp: {
                type: ['string', 'null']
              },
              youtube: {
                type: ['string', 'null']
              },
              instagram: {
                type: ['string', 'null']
              },
              facebook: {
                type: ['string', 'null']
              },
              website: {
                type: ['string', 'null']
              },
              tiktok: {
                type: ['string', 'null']
              },
              twitter: {
                type: ['string', 'null']
              },
              bandsintown: {
                type: ['object', 'null'],
                properties: {
                  appId: {
                    type: 'string'
                  },
                  artistId: {
                    type: 'string'
                  }
                },
                required: ['appId', 'artistId']
              }
            }
          }
        }
      }
    },
    compilations: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: {
          type: ['string', 'null']
        }
      }
    },
    stores: {
      type: 'array',
      items: {
        type: ['string', 'object']
      }
    },
    // Manual per-release corrections keyed by Bandcamp release id (LSG-181, src/releaseOverrides.js)
    releaseOverrides: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          slug: { type: 'string' },
          type: { type: 'string', enum: ['single', 'ep', 'album'] },
          formats: { type: 'array', items: { type: 'string', enum: ['Vinyl', 'CD', 'Cassette', 'Box Set', 'USB Stick'] } },
          labels: {
            type: 'array',
            items: {
              type: ['string', 'object'],
              properties: { name: { type: 'string' }, url: { type: 'string' } }
            }
          },
          note: { type: 'string' }
        }
      }
    },
    newsletter: {
      type: 'object',
      properties: {
        provider: {
          type: ['string', 'null']
        },
        actionUrl: {
          type: ['string', 'null']
        },
        formId: {
          type: ['string', 'null']
        },
        listId: {
          type: ['string', 'null']
        }
      }
    }
  }
}

module.exports = { CONFIG_SCHEMA }
