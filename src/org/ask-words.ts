/** Words that mean the same thing when someone asks for help. Each line is 1
 * group. Add your company's own words here: this list is the whole trick. */
export const sameWords: string[][] = [
  ['refund', 'reimburse', 'reimbursement', 'money back', 'chargeback'],
  ['broken', 'fix', 'repair', 'fault', 'faulty', 'failure', 'dead', 'mend'],
  ['ticket', 'fare', 'pass'],
  ['pay', 'paycheck', 'payroll', 'wage', 'paystub', 'timesheet'],
  ['invoice', 'bill', 'vendor', 'supplier'],
  ['hire', 'hiring', 'recruit', 'job opening', 'applicant'],
  ['computer', 'laptop', 'password', 'wifi', 'printer', 'login'],
  ['injury', 'accident', 'hurt', 'first aid', 'incident'],
  ['schedule', 'roster', 'shift', 'timetable', 'sailing'],
  ['engine', 'motor', 'diesel'],
  ['radio', 'vhf'],
  ['paint', 'painting', 'coating', 'rust'],
  ['weld', 'welding', 'steel'],
  ['lost', 'found', 'left behind'],
  ['truck', 'freight', 'oversize'],
  ['complaint', 'angry', 'upset'],
  ['press', 'reporter', 'news', 'media'],
  ['law', 'legal', 'contract', 'lawyer'],
  ['training', 'course', 'certificate', 'license', 'credential'],
  ['wheelchair', 'accessible', 'accessibility', 'ramp'],
  ['fuel', 'spill', 'oil'],
  ['boat', 'vessel', 'ferry']
];

export const smallWords = new Set(
  'a an and are at about be can cant do does for from get has have help her him his how i in is it its me my need of on or our she he that the their them they this to us want was we what when where which who whom why will with would you your somebody someone something person ask talk'.split(
    ' '
  )
);
