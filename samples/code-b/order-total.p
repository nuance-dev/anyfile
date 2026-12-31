/* order-total.p: totals of open orders by customer */
DEFINE INPUT PARAMETER pcRegion AS CHARACTER NO-UNDO.

DEFINE VARIABLE deTotal AS DECIMAL NO-UNDO FORMAT "->>,>>9.99".

DEFINE TEMP-TABLE ttTotal NO-UNDO
    FIELD CustNum LIKE Customer.CustNum
    FIELD Amount  AS DECIMAL
    INDEX idxAmount IS PRIMARY Amount DESCENDING.

FOR EACH Customer NO-LOCK WHERE Customer.Region = pcRegion:
    deTotal = 0.
    FOR EACH Order OF Customer NO-LOCK WHERE Order.OrderStatus = "Open",
        EACH OrderLine OF Order NO-LOCK:
        deTotal = deTotal + OrderLine.Price * OrderLine.Qty.
    END.
    CREATE ttTotal.
    ASSIGN ttTotal.CustNum = Customer.CustNum
           ttTotal.Amount  = deTotal.
END.

FOR EACH ttTotal:
    DISPLAY ttTotal WITH FRAME fTotals DOWN.
END.
