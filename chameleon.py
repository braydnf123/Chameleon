#libraries:
import numpy
import pandas
import random
import shutil

from player_class import Player

#game initialization:
gameActive = True
playerCount = 0
playerList = []
roundNum = 1
print("Welcome to Chameleon! The party game for mimicry and getting personal.")
while(playerCount < 3):
    playerCount = int(input("How many players are playing this round? "))
    for i in range(playerCount):
        playerName = input("Enter Player Name: ")
        playerList.append(Player(playerName, 0))
print("\n" * 50)

#round initialization:
while(gameActive == True):

    #role selection:
    juryList = [0] * playerCount
    questionList = []
    target = playerList[random.randint(0,playerCount-1)].name
    chameleon = target
    while(chameleon == target):
        chameleon = playerList[random.randint(0,playerCount-1)].name
    for i in range(playerCount):
        juryList[i] = playerList[i].name
    juryList.remove(target)
    juryList.remove(chameleon)
    juryCount = len(juryList)

    print("Round " + str(roundNum) + ":")
    print("-" * shutil.get_terminal_size().columns)
    print("\n\n\n\n")
    print("The target (player being imitated): " + target)
    print("The chameleon is: " + chameleon)

    #question generation/selection:
    print("Now each member of the jury must write a question they would like to ask to determine which response was written by the chameleon.")
    for i in range(juryCount):
        questionList.append(input("Hi " + juryList[i] + "! Please write your question: "))
    print("\n" * 50)
    print("Perfect! Now everyone please vote on which question you would like to ask the target and chameleon.")
    print(".")
    print(".")
    print(".")
    voteCount = [0] * len(questionList)
    for i in range(juryCount):
        print("Hi " + juryList[i] + "! Please vote on your favorite question from the following:")
        for i in range(len(questionList)):
            print(f"{i+1}. {questionList[i]}")
        vote = int(input("Please type the number corresponding to your favorite question: "))
        voteCount[vote-1] = voteCount[vote-1] + 1
        print("\n" * 50)
    question = questionList[voteCount.index(max(voteCount))] #if there's a tie, first question wins
    print("\n" * 50)
    print("The selected question was: " + question)

    #response:
    target_response = input("Hi " + target + "! Please write a brief response to the question as accurate to yourself as possible: ")
    print("\n" * 50)
    chameleon_response = input("Hi " + chameleon + "! Please write a brief response to the question how you think the target would answer the question: ")
    print("\n" * 50)
    tar_cham_list = [chameleon_response, target_response]
    random.shuffle(tar_cham_list)
    print("The chameleon and target have written their responses and they have been scrambled. Now the jury must determine which response was written by the chameleon.")
    print("Take one minute to discuss your opinions. A majority vote is required for the jury to win. In the event of a tie, a random response will be selected.")
    print(".")
    print(".")
    print(".")

    #voting:
    voteCount = [0] * 2
    for i in range(juryCount):
        print("Hi " + juryList[i] + "! Please vote on which of the following responses was written by the chameleon (immitating " + target + "): \n")
        print("1. \"" + tar_cham_list[0] + "\"\n")
        print("2. \"" + tar_cham_list[1] + "\"\n")
        vote = int(input("Please type the number corresponding to the response you believe is the chameleon's: "))
        voteCount[vote-1] = voteCount[vote-1] + 1
        print("\n" * 50)
        if(voteCount[0] == voteCount[1]):
            tie = True
            chameleon_guess = tar_cham_list[random.randint(0,1)]
        else:
            tie = False
            chameleon_guess = tar_cham_list[voteCount.index(max(voteCount))]
    if(chameleon_guess == chameleon_response):
        correctGuess = True
    else:
        correctGuess = False
    print("\n" * 50)

    #results:
    if(tie == True):
        print("The jury could not agree! The voting resulted in a tie. Random tiebreaker activated!")
        print("\n.")
        print(".")
        print(".")
        input()
    print("The response the jury voted that the chameleon wrote: \"" + chameleon_guess + "\"")
    print("\n.")
    print(".")
    print(".")
    input()
    if(correctGuess == True):
        print("The person the jury voted as the chameleon was: " + chameleon)
        print("\n.")
        print(".")
        print(".")
        input()
        print("They were correct. The jury wins the round! \n")
        for i in range(playerCount):
            if(playerList[i].name != target and playerList[i].name != chameleon):
                playerList[i].points = playerList[i].points + 500
                print("+500 points for " + playerList[i].name + "\n")
    else:
        print("The person the jury voted as the chameleon was: " + target)
        print("\n.")
        print(".")
        print(".")
        input()
        print("They were incorrect. The chameleon & target win the round! \n")
        for i in range(playerCount):
            if(playerList[i].name == target or playerList[i].name == chameleon):
                playerList[i].points = playerList[i].points + 1000
                print("+1000 points for " + playerList[i].name + "\n")
    
    #game end:
    winnerList = []
    for i in range(playerCount):
        if(playerList[i].points >= 3000):
            winnerList.append(playerList[i])
    if(len(winnerList) == 1):
        print("Congratulations " + winnerList[0].name + "! You have " + str(winnerList[0].points) + "/3000 points. You Win!")
        gameActive = False
        break
    elif(len(winnerList) > 1):
        highestScore = max(p.points for p in winnerList)
        topWinners = []
        for i in range(len(winnerList)):
            if(winnerList[i].points == highestScore):
                topWinners.append(winnerList[i])
        if(len(topWinners) == 1):
            print("Congratulations " + topWinners[0].name + "! You have " + str(topWinners[0].points) + "/3000 points. You Win!")
            gameActive = False
            break
        else:
            tiedNames = ""
            for i in range(len(topWinners)):
                tiedNames += topWinners[i].name
                if(i < len(topWinners) - 1):
                    tiedNames += " and "
                print("Congratulations " + tiedNames + "! You tied with " + str(highestScore) + "/3000 points. You Win!")
            gameActive = False
            break
    #game continue:
    input()
    print("\n" * 50)
    print("Current Scoreboard: ")
    print("-" * shutil.get_terminal_size().columns)
    sortedPlayerList = sorted(playerList, key=lambda Player: Player.points, reverse=True)
    max_name_len = max(len(p.name) for p in sortedPlayerList)
    for i, player in enumerate(sortedPlayerList, start=1):
        print(f"{i:>2}. {player.name:<{max_name_len}} :     {player.points:>4} points")
    print("\n\n\n")
    cont = input("Press enter to continue to the next round or type q to quit. ")
    if(cont == "q"):
        gameActive = False
    print("\n" * 50)
    roundNum = roundNum + 1