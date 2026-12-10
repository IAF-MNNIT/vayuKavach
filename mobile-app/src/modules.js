// Registry of the three independent modules: schema, data collections, routes and look.
import roadSchema from './data/surveySchema.json';
import mentalSchema from './data/mentalSchema.json';
import firingSchema from './data/firingSchema.json';
import { MOD } from './theme';

export const MODULES = {
  road: {
    key: 'road', title: 'Road Safety', subtitle: 'Driver survey & road-accident reporting', icon: 'directions-car',
    color: MOD.road.color, bg: MOD.road.bg, schema: roadSchema, surveys: 'surveys', reports: 'accidents',
    home: 'dashboard', survey: 'survey', report: 'report', insights: 'insights', draftKey: 'iaf.surveyDraft.v1', idPrefix: 'SRV',
  },
  mental: {
    key: 'mental', title: 'Mental Health', subtitle: 'Anonymous wellbeing survey', icon: 'psychology',
    color: MOD.mental.color, bg: MOD.mental.bg, schema: mentalSchema, surveys: 'mentalSurveys', reports: null,
    home: 'mh.home', survey: 'mh.survey', report: null, insights: 'mh.insights', draftKey: 'iaf.surveyDraft.mental.v1', idPrefix: 'MHS',
  },
  firing: {
    key: 'firing', title: 'Inadvertent Firing', subtitle: 'Weapon-safety survey & incident reporting', icon: 'gps-fixed',
    color: MOD.firing.color, bg: MOD.firing.bg, schema: firingSchema, surveys: 'firingSurveys', reports: 'firingReports',
    home: 'fw.home', survey: 'fw.survey', report: 'fw.report', insights: 'fw.insights', draftKey: 'iaf.surveyDraft.firing.v1', idPrefix: 'WHS',
  },
};

// which module a route belongs to (null for the Home and Settings screens)
export function moduleOf(routeName) {
  if (!routeName) return null;
  if (routeName.indexOf('mh.') === 0) return 'mental';
  if (routeName.indexOf('fw.') === 0) return 'firing';
  if (['dashboard', 'survey', 'report', 'insights'].indexOf(routeName) >= 0) return 'road';
  return null;
}
