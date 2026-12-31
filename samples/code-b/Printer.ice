#pragma once

module Office
{
    enum PaperSize { A5, A4, Letter }

    exception OutOfPaper
    {
        string tray;
    }

    struct Job
    {
        long id;
        string title;
        int pages;
        PaperSize size;
    }

    sequence<Job> JobList;

    interface PrinterCallback
    {
        void finished(Job job);
    }

    interface Printer
    {
        ["amd"] long print(string title, int pages, PaperSize size) throws OutOfPaper;
        idempotent JobList waiting();
        void watch(PrinterCallback* callback);
    }
}
