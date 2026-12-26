# Turn daily sales in Grist into weekly totals

A delivery takes ten weeks. How much stock would cover nine out of ten
simulated lead times? First check the daily counts for one product at one
location. This [Grist Widget Creator](https://support.getgrist.com/widget-creator/)
example totals complete Monday–Sunday weeks and shows the change from the
previous week. You can save the totals and run the forecast in Python.

## Try the synthetic shop

1. Download the raw [daily.csv](daily.csv) and import it into a new Grist
   document. Use **Date** for `Day` and a numeric column for `Units`. The 84
   rows include a known zero each Sunday.
2. Choose **Add New → Create your own** and select the daily table. Open
   **Edit source**. Review and paste the entire [widget.html](widget.html)
   file, then save. Grist provides `grist-plugin-api.js` inside the widget.
3. Use **Read selected table** access. Map **Day** to `Day` and **Units sold**
   to `Units`. Check the range before exporting. The final week starts on
   2026-03-23 and has 41 units, down 18% from 50.
4. Choose **Save weekly CSV**. The file should match [weeks.csv](../weeks.csv).
   Try removing a day from the middle of the sample. The widget should name
   the missing date and remove the download until you restore it.

## Run the forecast

In the [weekly planner](https://primitive-stockroom.vercel.app/weekly/),
choose **Open CSV**, select this download, set **Lead time** to ten weeks
and choose **Run 5,000 trials**. Expect a target of 484. With 180 in stock
the gap is 304 units. The planner reads the file in the tab.

To check the same file locally, use Python 3.11+ from the checkout’s `python/` folder or the extracted
[Stockroom worker ZIP](../README.md). Adjust the download path if needed.

```sh
python3 -EBS -m stockroom "$HOME/Downloads/weeks.csv" --horizon 10
```

Expect a `p90` of **484**. With `--horizon 4` the sample gives **199**.
The model draws past weeks independently, so it misses trends and seasonality.

For a saved request, follow [the separate worker steps](../README.md#finish-in-another-python-process)
on a machine with persistent disk. Replace the sample input and horizon with
`"$HOME/Downloads/weeks.csv" --horizon 10`. Review the saved counts before
approving. Nothing in the widget starts a job.

## Use your own table

Grist stores the widget in the document. Use a document you trust and have
permission to edit. This code uses the mapped columns and makes no external
data requests. The download contains only Monday dates and weekly counts.
Keep that file and any saved request private.

Check the widget’s filters and date range. It uses the selected rows and
cannot tell whether products are mixed or whole weeks have been filtered
off either end. Use 4–520 complete weeks with exactly one daily total per
date. Keep the counts whole and nonnegative, with at most 1,000,000 units
per week. Enter zero only when you know there were no sales.
