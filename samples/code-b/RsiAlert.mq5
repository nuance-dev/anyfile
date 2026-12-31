#property indicator_separate_window
#property indicator_buffers 1
#property indicator_plots   1
#property indicator_type1   DRAW_LINE
#property indicator_color1  clrDodgerBlue

input int InpPeriod = 14;

double RsiBuffer[];
int    handle;

int OnInit()
{
   SetIndexBuffer(0, RsiBuffer, INDICATOR_DATA);
   handle = iRSI(_Symbol, _Period, InpPeriod, PRICE_CLOSE);
   return(handle == INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED);
}

int OnCalculate(const int rates_total, const int prev_calculated, const int begin, const double &price[])
{
   int count = (prev_calculated == 0) ? rates_total : rates_total - prev_calculated + 1;
   if(CopyBuffer(handle, 0, 0, count, RsiBuffer) <= 0) return(0);
   if(RsiBuffer[rates_total - 1] > 70) Alert(_Symbol, " is overbought");
   return(rates_total);
}
