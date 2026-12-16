/**
 * Which side of the desk is showing: Simple (plain words, what to play and what to skip) or
 * Analysis (every number). Same lines, slip and bets behind both.
 */
export type View = "simple" | "analysis";

export const DEFAULT_VIEW: View = "simple";

/** Kept on each device (it isn't a synced key), so a phone can stay simple while the PC shows everything. */
export const VIEW_KEY = "desk.view.v1";

/** Runs in <head> before anything is drawn, so the right menu is there from the first frame. */
export const VIEW_SCRIPT = `(function(){var v="${DEFAULT_VIEW}";try{if(localStorage.getItem("${VIEW_KEY}")==='"analysis"')v="analysis"}catch(e){}document.documentElement.setAttribute("data-view",v)})()`;
