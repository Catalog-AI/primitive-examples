import unittest

from stock_demand import MONTHS, simulate


class StockTest(unittest.TestCase):
    def test_same_demand_as_the_local_fastapi_forecast(self):
        # The reference worker reports 100,000 months, stockouts and total shortfall.
        self.assertEqual(MONTHS, 100_000)
        self.assertEqual(simulate(300), (300, 49_415, 1_319_085))
        self.assertEqual(simulate(350), (350, 6_318, 94_797))


if __name__ == "__main__":
    unittest.main()
