/** Adds a menu to the sheet and greets whoever has a birthday today. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Birthdays')
    .addItem('Send greetings', 'sendGreetings')
    .addToUi();
}

function sendGreetings() {
  const sheet = SpreadsheetApp.getActive().getSheetByName('Friends');
  const [, ...rows] = sheet.getDataRange().getValues();
  const today = Utilities.formatDate(new Date(), 'GMT', 'MM-dd');

  for (const [name, email, born] of rows) {
    if (Utilities.formatDate(born, 'GMT', 'MM-dd') !== today) continue;
    GmailApp.sendEmail(email, `Happy birthday, ${name}!`, 'Have cake.');
  }
}
