//+------------------------------------------------------------------+
//| Buys when the fast average crosses above the slow one            |
//+------------------------------------------------------------------+
#property strict

input int    FastPeriod = 12;
input int    SlowPeriod = 26;
input double Lots       = 0.1;
input int    Magic      = 4711;

void OnTick()
{
   double fast0 = iMA(NULL, 0, FastPeriod, 0, MODE_EMA, PRICE_CLOSE, 1);
   double fast1 = iMA(NULL, 0, FastPeriod, 0, MODE_EMA, PRICE_CLOSE, 2);
   double slow0 = iMA(NULL, 0, SlowPeriod, 0, MODE_EMA, PRICE_CLOSE, 1);
   double slow1 = iMA(NULL, 0, SlowPeriod, 0, MODE_EMA, PRICE_CLOSE, 2);

   if(OrdersTotal() == 0 && fast1 < slow1 && fast0 > slow0)
   {
      int ticket = OrderSend(Symbol(), OP_BUY, Lots, Ask, 3, 0, 0, "cross", Magic, 0, clrGreen);
      if(ticket < 0) Print("OrderSend failed: ", GetLastError());
   }
}
