// Older Practice hosts do not subscribe on behalf of their sheets.
export function watchSheetIdentity(lifecycle,browserData,student,onAccessLost) {
  return lifecycle.watchesIdentity ? null :
    browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
}
