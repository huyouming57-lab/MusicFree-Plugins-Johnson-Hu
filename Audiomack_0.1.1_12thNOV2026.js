"use strict";

// Based on maotoumao/MusicFreePlugins.
// Original author: 猫头猫. Retains the upstream license.

const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
const CryptoJS = require("crypto-js");

const API = "https://api.audiomack.com/v1";
const ROOT = "https://audiomack.com";
const SIZE = 20;

const headers = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/142.0.0.0 Safari/537.36",
  accept: "application/json, text/plain, */*",
  origin: ROOT,
  referer: ROOT + "/",
};

function encode(value) {
  return encodeURIComponent(
    String(value == null ? "" : value)
  ).replace(/[!'()*]/g, function (character) {
    return "%" + character.charCodeAt(0).toString(16).toUpperCase();
  });
}

function nonce() {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  let result = "";

  for (let index = 0; index < 32; index++) {
    result += characters.charAt(
      Math.floor(Math.random() * characters.length)
    );
  }

  return result;
}

function signature(path, params) {
  const pairs = [];

  Object.keys(params).forEach(function (key) {
    const values = Array.isArray(params[key])
      ? params[key]
      : [params[key]];

    values.forEach(function (value) {
      pairs.push([encode(key), encode(value)]);
    });
  });

  pairs.sort(function (a, b) {
    return a[0] < b[0]
      ? -1
      : a[0] > b[0]
        ? 1
        : a[1] < b[1]
          ? -1
          : a[1] > b[1]
            ? 1
            : 0;
  });

  const normalized = pairs.map(function (pair) {
    return pair.join("=");
  }).join("&");

  const base =
    "GET&" +
    encode(API + path) +
    "&" +
    encode(normalized);

  return CryptoJS.HmacSHA1(
    base,
    "f3ac5b086f3eab260520d8e3049561e6&"
  ).toString(CryptoJS.enc.Base64);
}

async function request(path, values) {
  const params = Object.assign({}, values || {}, {
    oauth_consumer_key: "audiomack-js",
    oauth_nonce: nonce(),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000),
    oauth_version: "1.0",
  });

  Object.keys(params).forEach(function (key) {
    if (params[key] == null) delete params[key];
  });

  params.oauth_signature = signature(path, params);

  const response = await axios.get(API + path, {
    headers: headers,
    params: params,
    timeout: 15000,
  });

  const data = response.data;

  if (
    !data ||
    typeof data !== "object" ||
    data.error ||
    data.errorcode ||
    data.error_code
  ) {
    throw new Error(
      "Audiomack: " +
      (
        data &&
        (
          data.message ||
          data.error_description ||
          (typeof data.error === "string" ? data.error : "")
        ) ||
        "invalid API response"
      )
    );
  }

  return data;
}

function image(raw) {
  const value = raw.image || raw.image_base;

  return typeof value === "string" && value.startsWith("//")
    ? "https:" + value
    : value;
}

function artistName(value) {
  return typeof value === "string"
    ? value
    : value && (value.name || value.artist) || "";
}

function song(raw) {
  return {
    id: raw.song_id || raw.id,
    title: raw.title || "",
    artist: artistName(raw.artist) || artistName(raw.uploader),
    artwork: image(raw),
    duration: Number(raw.duration) || undefined,
    album: typeof raw.album === "string"
      ? raw.album
      : raw.album && raw.album.title,
    url_slug: raw.url_slug,
    artist_slug:
      raw.artist_slug ||
      raw.uploader && raw.uploader.url_slug,
  };
}

function album(raw) {
  return {
    id: raw.id,
    title: raw.title,
    artist: artistName(raw.artist),
    artwork: image(raw),
    url_slug: raw.url_slug,
    artist_slug:
      raw.artist_slug ||
      raw.uploader && raw.uploader.url_slug,

    _musicList: Array.isArray(raw.tracks)
      ? raw.tracks.map(function (track) {
          return Object.assign({}, song(track), {
            artwork: image(track) || image(raw),
            album: raw.title,
          });
        })
      : undefined,
  };
}

function sheet(raw) {
  const owner =
    raw.artist && typeof raw.artist === "object"
      ? raw.artist
      : raw.uploader || {};

  return {
    id: raw.id,
    title: raw.title,
    artist: artistName(raw.artist) || artistName(owner),
    artwork: image(raw),
    coverImg: image(raw),
    worksNum: raw.track_count,
    url_slug: raw.url_slug,

    artistItem: {
      id: owner.id,
      name: owner.name,
      avatar: image(owner),
      url_slug: owner.url_slug,
    },
  };
}

function artist(raw) {
  return {
    id: raw.id,
    name: raw.name || raw.artist,
    avatar: image(raw),
    url_slug: raw.url_slug,
  };
}

function results(data) {
  const value = Array.isArray(data) ? data : data.results;

  if (!Array.isArray(value)) {
    throw new Error("Audiomack: unexpected list response");
  }

  return value;
}

function pageNumber(page) {
  return Math.max(1, Math.floor(Number(page) || 1));
}

async function search(query, page, type) {
  const types = {
    music: ["songs", song],
    album: ["albums", album],
    sheet: ["playlists", sheet],
    artist: ["artists", artist],
  };

  const spec = types[type || "music"];

  if (!spec || !String(query || "").trim()) {
    return { isEnd: true, data: [] };
  }

  const items = results(
    await request("/search", {
      q: String(query).trim(),
      page: pageNumber(page),
      limit: SIZE,
      show: spec[0],
      sort: "popular",
    })
  );

  return {
    isEnd: items.length < SIZE,
    data: items.map(spec[1]),
  };
}

async function getMediaSource(item, quality) {
  if (!/^\d+$/.test(String(item.id || ""))) {
    throw new Error("Audiomack: missing numeric song ID");
  }

  // All quality settings use the stream Audiomack makes available.
  const data = await request("/music/play/" + item.id, {
    environment: "desktop-web",
    hq: quality !== "low",
    section: "/search",
  });

  const url = data.signedUrl || data.signed_url;

  if (typeof url !== "string" || !/^https:\/\//i.test(url)) {
    throw new Error(
      "Audiomack: no playable URL; track may be unavailable, " +
      "restricted, or require an account"
    );
  }

  return {
    url: url,
    headers: {
      "user-agent": headers["user-agent"],
      referer: ROOT + "/",
      origin: ROOT,
    },
  };
}

async function getArtistWorks(item, page, type) {
  const isAlbum = type === "album";

  if (type && type !== "music" && !isAlbum) {
    return { isEnd: true, data: [] };
  }

  const items = results(
    await request("/search_artist_content", {
      artist_id: item.id,
      limit: SIZE,
      page: pageNumber(page),
      sort: "rank",
      type: isAlbum ? "albums" : "songs",
    })
  );

  return {
    isEnd: items.length < SIZE,
    data: items.map(isAlbum ? album : song),
  };
}

function tracks(data) {
  const value = data.results || data;

  if (!value || !Array.isArray(value.tracks)) {
    throw new Error("Audiomack: track list unavailable");
  }

  return {
    title: value.title,
    musicList: value.tracks.map(function (track) {
      return Object.assign({}, song(track), {
        artwork: image(track) || image(value),
        album: typeof track.album === "string"
          ? track.album
          : value.title,
      });
    }),
  };
}

async function getMusicSheetInfo(item, page) {
  if (pageNumber(page) > 1) {
    return { isEnd: true, musicList: [] };
  }

  if (!/^\d+$/.test(String(item.id || ""))) {
    throw new Error("Audiomack: missing playlist ID");
  }

  // Uses the current API instead of obsolete Next.js page data.
  const list = tracks(
    await request("/playlist/" + item.id + "/")
  );

  return {
    isEnd: true,
    musicList: list.musicList,
  };
}

async function getAlbumInfo(item) {
  if (Array.isArray(item._musicList)) {
    return {
      musicList: item._musicList.map(function (track) {
        return Object.assign({}, track);
      }),
    };
  }

  if (item.artist_slug && item.url_slug) {
    return tracks(
      await request(
        "/music/album/" +
        encode(item.artist_slug) +
        "/" +
        encode(item.url_slug)
      )
    );
  }

  throw new Error(
    "Audiomack: album tracks missing; search for the album again"
  );
}

async function getRecommendSheetTags() {
  const data = await request("/playlist/categories");

  const categories = Array.isArray(data)
    ? data
    : Array.isArray(data.results)
      ? data.results
      : data.results && data.results.categories;

  if (!Array.isArray(categories)) {
    throw new Error("Audiomack: playlist categories unavailable");
  }

  return {
    data: [{ data: categories }],
  };
}

async function getRecommendSheetsByTag(tag, page) {
  const data = await request("/playlist/categories", {
    featured: "yes",
    limit: SIZE,
    page: pageNumber(page),
    slug: tag && tag.url_slug || "whats-new",
  });

  const items = data.results && data.results.playlists;

  if (!Array.isArray(items)) {
    throw new Error(
      "Audiomack: playlist recommendations unavailable"
    );
  }

  return {
    isEnd: items.length < SIZE,
    data: items.map(sheet),
  };
}

const GENRES = [
  ["", "All Genres"],
  ["afrobeats", "Afrosounds"],
  ["rap", "Hip-Hop/Rap"],
  ["latin", "Latin"],
  ["caribbean", "Caribbean"],
  ["pop", "Pop"],
  ["rb", "R&B"],
  ["gospel", "Gospel"],
  ["electronic", "Electronic"],
  ["rock", "Rock"],
  ["punjabi", "Punjabi"],
  ["country", "Country"],
  ["instrumental", "Instrumental"],
  ["podcast", "Podcast"],
];

async function getTopLists() {
  return ["trending", "recent"].map(function (type) {
    return {
      title: type === "trending"
        ? "Trending Songs"
        : "Recently Added Music",

      data: GENRES.map(function (genre) {
        return {
          id: type + ":" + (genre[0] || "all"),
          title: genre[1],
          url_slug: genre[0],
          type: type,
        };
      }),
    };
  });
}

async function getTopListDetail(item, page) {
  const type = item.type === "recent" ? "recent" : "trending";
  const slug = item.url_slug;

  if (
    slug &&
    !GENRES.some(function (genre) {
      return genre[0] === slug;
    })
  ) {
    throw new Error("Audiomack: unknown genre");
  }

  const path =
    "/music/" +
    (slug ? slug + "/" : "") +
    type +
    "/page/" +
    pageNumber(page);

  const items = results(
    await request(path, { type: "song" })
  );

  return Object.assign({}, item, {
    musicList: items.map(song),
  });
}

module.exports = {
  platform: "Audiomack",
  author: "Johnson Hu",
  version: "0.1.1",
  appVersion: ">=0.0",
  cacheControl: "no-store",
  primaryKey: ["id", "url_slug"],
  supportedSearchType: ["music", "album", "sheet", "artist"],

  search: search,
  getMediaSource: getMediaSource,
  getArtistWorks: getArtistWorks,
  getAlbumInfo: getAlbumInfo,
  getMusicSheetInfo: getMusicSheetInfo,
  getRecommendSheetTags: getRecommendSheetTags,
  getRecommendSheetsByTag: getRecommendSheetsByTag,
  getTopLists: getTopLists,
  getTopListDetail: getTopListDetail,
};