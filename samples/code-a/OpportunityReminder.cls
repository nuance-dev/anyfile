/**
 * Leaves a task for every deal that has gone quiet.
 */
public with sharing class OpportunityReminder implements Schedulable {
    private static final Integer QUIET_DAYS = 14;

    public void execute(SchedulableContext context) {
        Date limitDate = Date.today().addDays(-QUIET_DAYS);
        List<Task> tasks = new List<Task>();

        for (Opportunity deal : [
            SELECT Id, Name, OwnerId
            FROM Opportunity
            WHERE IsClosed = false AND LastActivityDate < :limitDate
        ]) {
            tasks.add(new Task(
                WhatId = deal.Id,
                OwnerId = deal.OwnerId,
                Subject = 'Call about ' + deal.Name
            ));
        }
        insert tasks;
        System.debug('Reminders: ' + tasks.size());
    }
}
