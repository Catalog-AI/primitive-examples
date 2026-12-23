import asyncio
from concurrent.futures import ProcessPoolExecutor

from shiny import App, reactive, render, ui

from stock_demand import MONTHS, simulate

app_ui = ui.page_fluid(
    ui.panel_title("How much does running out of stock cost?"),
    ui.p("Changes to the order apply to the next simulation."),
    ui.layout_columns(
        ui.input_slider("units", "Units to order", 200, 400, 300, step=5),
        ui.input_slider("margin", "Profit per sale ($)", 1, 20, 5),
    ),
    ui.output_text("plan"),
    ui.input_task_button("run", "Simulate 100,000 months", label_busy="Simulating…"),
    ui.output_text("forecast"),
)

# Share a single worker across sessions. Each session owns its task and result.
pool = ProcessPoolExecutor(max_workers=1)


def server(input, output, session):
    @render.text
    def plan():
        value = input.units() * input.margin()
        return f"If the next order sells out, it earns ${value:,.0f}."

    @ui.bind_task_button(button_id="run")
    @reactive.extended_task
    async def calculate(units):
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(pool, simulate, units)

    @reactive.effect
    @reactive.event(input.run)
    def start():
        calculate(input.units())

    @render.text
    def forecast():
        units, stockouts, missed_sales = calculate.result()
        # Changing the margin reprices this result without another simulation.
        cost = missed_sales / MONTHS * input.margin()
        return (
            f"With {units} units, demand exceeded stock in {stockouts:,} of "
            f"{MONTHS:,} months. Average lost profit was ${cost:,.2f} per month."
        )


app = App(app_ui, server)
app.on_shutdown(pool.shutdown)
