import { STEAM_APP_ID } from './constants.js';

export function makeSteamWebUrl(id: string) {
  return 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + id;
}

export function makeSteamClientUrl(id: string) {
  return 'steam://url/CommunityFilePage/' + id;
}

export function makeSteamSearchUrl(query: string) {
  return 'https://steamcommunity.com/workshop/browse/?appid=' + STEAM_APP_ID + '&searchtext=' + encodeURIComponent(query);
}
